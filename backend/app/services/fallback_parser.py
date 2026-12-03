"""Keyword and pattern based intent parsing used when the LLM is unavailable."""

import re
from typing import Any


TRANSACTION_ID_PATTERN = re.compile(r"\bTXN[-\s]*(\d+)\b", re.IGNORECASE)
NUMERIC_TRANSACTION_ID_PATTERN = re.compile(
    r"\b(?:transaction|payment)\s+(?:(?:by\s+)?(?:id|number)\s*)?(?:#|:)?\s*(\d+)\b",
    re.IGNORECASE,
)
DATE_RANGE_PATTERN = re.compile(
    r"\b(?:from\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|through|until)\s+(\d{4}-\d{2}-\d{2})\b",
    re.IGNORECASE,
)


def _extract_transaction_id(text: str) -> int | None:
    match = TRANSACTION_ID_PATTERN.search(text) or NUMERIC_TRANSACTION_ID_PATTERN.search(text)
    return int(match.group(1)) if match else None


def _extract_date_range(text: str) -> dict[str, str]:
    matches = list(DATE_RANGE_PATTERN.finditer(text))
    if not matches:
        return {}
    match = matches[-1]
    return {"date_from": match.group(1), "date_to": match.group(2)}


def _step(action: str, params: dict[str, Any], reason: str) -> dict[str, Any]:
    return {"action": action, "params": params, "reason": reason}


def _navigation_steps(
    current_app_state: dict[str, Any], route: str
) -> list[dict[str, Any]]:
    if current_app_state.get("route") == route:
        return []
    return [_step("navigate_to", {"path": route}, f"Open the {route.lstrip('/') or 'dashboard'} page.")]


def _clarification(utterance: str, question: str, missing: list[str]) -> dict[str, Any]:
    return {
        "intent": utterance,
        "confidence": 0.45,
        "steps": [],
        "needs_clarification": True,
        "clarification_question": question,
        "missing_params": missing,
    }


def parse_fallback(
    utterance: str, current_app_state: dict[str, Any]
) -> dict[str, Any]:
    """Recognize the supported payment, product, and report intents."""
    text = utterance.strip()
    normalized = text.lower()

    if ("why" in normalized or "root cause" in normalized) and (
        "payment" in normalized or "transaction" in normalized
    ):
        transaction_id = _extract_transaction_id(text) or current_app_state.get(
            "selectedTransactionId"
        )
        if transaction_id is None:
            return _clarification(
                text,
                "Which transaction should I investigate? Provide its transaction ID.",
                ["transaction id"],
            )
        return {
            "intent": text,
            "confidence": 0.82,
            "steps": _navigation_steps(current_app_state, "/transactions") + [
                _step("open_transaction", {"id": transaction_id}, "Open the specified payment."),
                _step("get_root_cause", {"id": transaction_id}, "Analyze why the payment failed."),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if "failed transactions" in normalized or "failed payments" in normalized:
        return {
            "intent": text,
            "confidence": 0.84,
            "steps": _navigation_steps(current_app_state, "/transactions") + [
                _step(
                    "find_failed_transactions",
                    _extract_date_range(text),
                    "Show transactions with failed payments.",
                ),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if ("open" in normalized or "show" in normalized or "view" in normalized) and (
        "transaction" in normalized or "payment" in normalized
    ):
        transaction_id = _extract_transaction_id(text)
        if transaction_id is None:
            return _clarification(
                text,
                "Which transaction should I open? Provide its transaction ID.",
                ["transaction id"],
            )
        return {
            "intent": text,
            "confidence": 0.8,
            "steps": _navigation_steps(current_app_state, "/transactions") + [
                _step("open_transaction", {"id": transaction_id}, "Open the specified transaction."),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if (
        "top" in normalized
        and "product" in normalized
        and ("rating" in normalized or "rated" in normalized)
    ):
        match = re.search(r"\btop\s+(\d+)\b", normalized)
        if not match or not 2 <= int(match.group(1)) <= 4:
            return _clarification(
                text,
                "How many products should I compare? Choose between 2 and 4.",
                ["topN"],
            )
        count = int(match.group(1))
        return {
            "intent": text,
            "confidence": 0.8,
            "steps": _navigation_steps(current_app_state, "/products") + [
                _step(
                    "select_products",
                    {"topN": count, "sortBy": "rating"},
                    f"Select the top {count} products by rating.",
                ),
                _step("compare_products", {}, "Compare the selected products."),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if "compare" in normalized and ("selected products" in normalized or "these products" in normalized):
        selected_ids = current_app_state.get("selectedProductIds", [])
        if not isinstance(selected_ids, list) or not 2 <= len(selected_ids) <= 4:
            return _clarification(
                text,
                "Select between 2 and 4 products before comparing them.",
                ["selectedProductIds"],
            )
        return {
            "intent": text,
            "confidence": 0.78,
            "steps": _navigation_steps(current_app_state, "/products") + [
                _step(
                    "select_products",
                    {"ids": selected_ids},
                    "Use the currently selected products.",
                ),
                _step("compare_products", {}, "Compare the already selected products."),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if "report" in normalized and any(
        word in normalized for word in ("generate", "create", "make", "prepare")
    ):
        if "last month" not in normalized and "last 30 days" not in normalized:
            return _clarification(
                text,
                "Which report period should I use?",
                ["period"],
            )
        steps = _navigation_steps(current_app_state, "/reports") + [
            _step(
                "generate_report",
                {"period": "last_30_days", "type": "summary"},
                "Generate a summary report for the last month.",
            ),
        ]
        if "prepare" in normalized:
            steps.append(
                _step("export_report", {}, "Export the prepared report.")
            )
        return {
            "intent": text,
            "confidence": 0.78,
            "steps": steps,
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if "export" in normalized and "report" in normalized:
        report_id = current_app_state.get("activeReportId")
        if report_id is None:
            return _clarification(
                text,
                "Which report should I export? Open or select a report first.",
                ["activeReportId"],
            )
        return {
            "intent": text,
            "confidence": 0.8,
            "steps": _navigation_steps(current_app_state, "/reports") + [
                _step("export_report", {"id": report_id}, "Export the active report."),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    return _clarification(
        text,
        "What would you like to do with transactions, products, or reports?",
        ["goal"],
    )
