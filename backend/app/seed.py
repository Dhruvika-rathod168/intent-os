from __future__ import annotations

from datetime import datetime, timedelta, timezone
import random
from typing import Any

from sqlalchemy.orm import Session

from app.auth import hash_password
from app.db import Base, SessionLocal, engine
from app.models import Product, Report, Transaction, TransactionEvent, User

SEED_PRODUCTS: list[dict[str, Any]] = [
    {
        "name": "Enterprise Cloud Gateway",
        "category": "Infrastructure",
        "price": 499.00,
        "rating": 4.8,
        "stock": 120,
        "features": ["Multi-region failover", "99.99% SLA", "Dedicated IP pool"],
    },
    {
        "name": "Realtime Fraud Shield",
        "category": "Security",
        "price": 299.00,
        "rating": 4.9,
        "stock": 85,
        "features": ["ML velocity scoring", "BIN/IP mismatch detection", "3DS2 routing"],
    },
    {
        "name": "Smart POS Terminal Pro",
        "category": "Hardware",
        "price": 349.00,
        "rating": 4.6,
        "stock": 42,
        "features": ["NFC & EMV chip", "Offline queue mode", "Dual-band Wi-Fi"],
    },
    {
        "name": "Global Payout API",
        "category": "Payments",
        "price": 199.00,
        "rating": 4.7,
        "stock": 200,
        "features": ["135+ currencies", "Instant SEPA & ACH", "Automated FX lock"],
    },
    {
        "name": "Subscription Billing Engine",
        "category": "Billing",
        "price": 149.00,
        "rating": 4.5,
        "stock": 150,
        "features": ["Usage-based metering", "Smart dunning retries", "Proration"],
    },
    {
        "name": "Merchant Analytics Suite",
        "category": "Analytics",
        "price": 129.00,
        "rating": 4.7,
        "stock": 180,
        "features": ["Cohort retention", "Chargeback telemetry", "CSV/JSON export"],
    },
    {
        "name": "Token Vault Compliance Pack",
        "category": "Security",
        "price": 399.00,
        "rating": 4.9,
        "stock": 64,
        "features": ["PCI-DSS Level 1", "Network tokenization", "Key rotation"],
    },
    {
        "name": "Checkout SDK Starter",
        "category": "Developer Tools",
        "price": 49.00,
        "rating": 4.4,
        "stock": 500,
        "features": ["Drop-in React UI", "Apple/Google Pay", "Webhook simulator"],
    },
    {
        "name": "Cross-Border Tax Engine",
        "category": "Compliance",
        "price": 179.00,
        "rating": 4.6,
        "stock": 95,
        "features": ["EU VAT & US sales tax", "Audit-ready invoices", "Rate updates"],
    },
    {
        "name": "Countertop Receipt Printer",
        "category": "Hardware",
        "price": 189.00,
        "rating": 4.3,
        "stock": 30,
        "features": ["Thermal 80mm", "USB-C & Bluetooth", "Auto-cutter"],
    },
    {
        "name": "Chargeback Dispute Copilot",
        "category": "Payments",
        "price": 249.00,
        "rating": 4.8,
        "stock": 110,
        "features": ["Auto-evidence bundle", "Card network API", "Win-rate tracking"],
    },
    {
        "name": "Sandbox Load Generator",
        "category": "Developer Tools",
        "price": 79.00,
        "rating": 4.5,
        "stock": 300,
        "features": ["Replay prod traffic", "Fault injection", "Latency histograms"],
    },
]

CUSTOMERS = [
    "Acme Corp",
    "Northstar Logistics",
    "Vanguard Retail",
    "Bluewave Health",
    "Solstice Media",
    "Kestrel Robotics",
    "Harborview Hospitality",
    "Pinnacle FinTech",
    "Cinder Studio",
    "Oakridge Bio",
    "Summit Freight",
    "Lumen Retail Group",
]

MERCHANTS = [
    "Stripe Gateway US",
    "Stripe Gateway EU",
    "Adyen Core",
    "Checkout.com Hub",
    "Braintree Direct",
]

CURRENCIES = ["USD", "EUR", "GBP"]

FAILURE_TEMPLATES: dict[str, list[tuple[str, str]]] = {
    "INSUFFICIENT_FUNDS": [
        ("payment_initiated", "Authorization requested for customer card ending in 8814"),
        ("gateway_request", "Sent ISO-8583 auth packet to issuing bank"),
        ("card_declined", "Issuer returned decline code 51: insufficient available balance"),
    ],
    "GATEWAY_TIMEOUT": [
        ("payment_initiated", "Checkout session created and card token verified"),
        ("gateway_request", "Dispatched capture request to upstream processor"),
        ("gateway_timeout", "Upstream processor timed out after 5000ms (HTTP 504)"),
        ("retry_failed", "Automatic retry #1 timed out awaiting processor response"),
    ],
    "CARD_EXPIRED": [
        ("payment_initiated", "Recurring billing attempt triggered for stored card"),
        ("card_validation", "Card expiry check flagged expiration date 01/25"),
        ("card_declined", "Issuer rejected transaction with code 54: expired card"),
    ],
    "FRAUD_SUSPECTED": [
        ("payment_initiated", "High-value checkout attempt submitted"),
        ("fraud_check_flagged", "Risk engine flagged velocity anomaly and IP/BIN country mismatch (score 91/100)"),
        ("payment_blocked", "Transaction blocked prior to settlement per fraud policy"),
    ],
}


def _build_events(
    status: str,
    failure_code: str | None,
    base_time: datetime,
    rng: random.Random,
) -> list[TransactionEvent]:
    """Build 2-4 chronological TransactionEvents matching the transaction outcome."""
    if status == "failed" and failure_code in FAILURE_TEMPLATES:
        templates = FAILURE_TEMPLATES[failure_code]
        count = min(len(templates), rng.randint(2, len(templates)))
        chosen = templates[:count] if count == len(templates) else [templates[0], *templates[-(count - 1):]]
    elif status == "success":
        chosen = [
            ("payment_initiated", "Checkout session initialized and card token validated"),
            ("gateway_authorized", "Issuing bank approved authorization hold"),
            ("settlement_completed", "Funds captured and queued for merchant payout"),
        ][: rng.randint(2, 3)]
    elif status == "pending":
        chosen = [
            ("payment_initiated", "Payment intent created by merchant checkout"),
            ("awaiting_3ds", "Waiting for customer 3D Secure challenge confirmation"),
        ]
    else:  # refunded
        chosen = [
            ("payment_initiated", "Original payment authorized and captured"),
            ("settlement_completed", "Initial settlement cleared"),
            ("refund_initiated", "Merchant issued full refund to original payment method"),
            ("refund_settled", "Refund confirmed by card network"),
        ][: rng.randint(3, 4)]

    events: list[TransactionEvent] = []
    offset_seconds = 0
    for event_type, message in chosen:
        offset_seconds += rng.randint(2, 45)
        events.append(
            TransactionEvent(
                type=event_type,
                message=message,
                timestamp=base_time + timedelta(seconds=offset_seconds),
            )
        )
    return events


def _create_showcase_transactions(
    products: list[Product],
    now: datetime,
) -> list[Transaction]:
    """Create deterministic failed transactions with clear root-cause event trails."""
    showcase_specs = [
        {
            "customer": "Acme Corp",
            "merchant": "Stripe Gateway EU",
            "amount": 2499.00,
            "currency": "USD",
            "failure_code": "GATEWAY_TIMEOUT",
            "created_at": now - timedelta(days=1, hours=4),
            "product": products[0],
            "events": [
                ("payment_initiated", "Checkout initiated for Enterprise Cloud Gateway ($2,499.00 USD)"),
                ("3ds_verified", "3D Secure 2 challenge passed for corporate Visa ending in 4242"),
                (
                    "gateway_timeout",
                    "Upstream processor eu-west-1 timed out after 5000ms (HTTP 504) awaiting bank auth",
                ),
                (
                    "retry_exhausted",
                    "Automatic retry #1 failed with HTTP 504 gateway timeout; transaction marked GATEWAY_TIMEOUT",
                ),
            ],
        },
        {
            "customer": "Bluewave Health",
            "merchant": "Adyen Core",
            "amount": 598.00,
            "currency": "USD",
            "failure_code": "CARD_EXPIRED",
            "created_at": now - timedelta(days=2, hours=7),
            "product": products[1],
            "events": [
                ("payment_initiated", "Monthly subscription renewal triggered for Realtime Fraud Shield"),
                ("card_validation", "Tokenized Mastercard ending in 1094 presented with expiry 01/25"),
                ("card_declined", "Issuer returned ISO code 54 (Expired Card); customer notified to update card"),
            ],
        },
        {
            "customer": "Pinnacle FinTech",
            "merchant": "Checkout.com Hub",
            "amount": 1745.00,
            "currency": "EUR",
            "failure_code": "FRAUD_SUSPECTED",
            "created_at": now - timedelta(days=3, hours=2),
            "product": products[6],
            "events": [
                ("payment_initiated", "Checkout initiated for Token Vault Compliance Pack bundle"),
                (
                    "fraud_check_flagged",
                    "Velocity rule triggered: 6 rapid attempts in 90s from mismatched IP/BIN region",
                ),
                ("payment_blocked", "Risk score 94/100 exceeded threshold; blocked with FRAUD_SUSPECTED"),
            ],
        },
    ]

    transactions: list[Transaction] = []
    for spec in showcase_specs:
        base_time: datetime = spec["created_at"]
        events = [
            TransactionEvent(
                type=event_type,
                message=message,
                timestamp=base_time + timedelta(seconds=(idx + 1) * 12),
            )
            for idx, (event_type, message) in enumerate(spec["events"])
        ]
        transactions.append(
            Transaction(
                customer=spec["customer"],
                merchant=spec["merchant"],
                amount=spec["amount"],
                currency=spec["currency"],
                status="failed",
                failure_code=spec["failure_code"],
                created_at=base_time,
                product_id=spec["product"].id,
                events=events,
            )
        )
    return transactions


def seed_database(db: Session) -> dict[str, int]:
    """Reset schema and populate users, products, ~200 transactions, events, and reports."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    rng = random.Random(42)
    now = datetime.now(timezone.utc)

    # 1. Seed 3 demo users (password: "demo123")
    demo_hash = hash_password("demo123")
    users = [
        User(name="Alex Rivera", email="viewer@webintentos.dev", password_hash=demo_hash, role="viewer"),
        User(name="Maya Chen", email="analyst@webintentos.dev", password_hash=demo_hash, role="analyst"),
        User(name="Jordan Patel", email="admin@webintentos.dev", password_hash=demo_hash, role="admin"),
    ]
    db.add_all(users)
    db.flush()

    # 2. Seed 12 products
    products = [Product(**item) for item in SEED_PRODUCTS]
    db.add_all(products)
    db.flush()

    # 3. Seed 200 transactions across the last 60 days (30 failed = 15%, including 3 showcase failures)
    transactions: list[Transaction] = _create_showcase_transactions(products, now)

    remaining_statuses = (
        ["failed"] * 27
        + ["success"] * 150
        + ["pending"] * 10
        + ["refunded"] * 10
    )
    rng.shuffle(remaining_statuses)
    failure_codes = list(FAILURE_TEMPLATES.keys())

    for status in remaining_statuses:
        product = rng.choice(products)
        quantity = rng.randint(1, 3)
        amount = round(product.price * quantity, 2)
        created_at = now - timedelta(
            days=rng.randint(0, 59),
            hours=rng.randint(0, 23),
            minutes=rng.randint(0, 59),
        )
        failure_code = rng.choice(failure_codes) if status == "failed" else None

        tx = Transaction(
            customer=rng.choice(CUSTOMERS),
            merchant=rng.choice(MERCHANTS),
            amount=amount,
            currency=rng.choice(CURRENCIES),
            status=status,
            failure_code=failure_code,
            created_at=created_at,
            product_id=product.id,
            events=_build_events(status, failure_code, created_at, rng),
        )
        transactions.append(tx)

    db.add_all(transactions)
    db.flush()

    # 4. Seed summary reports
    failed_count = sum(1 for tx in transactions if tx.status == "failed")
    success_count = sum(1 for tx in transactions if tx.status == "success")
    total_volume = round(sum(tx.amount for tx in transactions if tx.status == "success"), 2)

    reports = [
        Report(
            name="60-Day Payment Health Summary",
            period="last_60_days",
            created_by=users[1].id,  # analyst
            created_at=now - timedelta(hours=6),
            data={
                "total_transactions": len(transactions),
                "success_count": success_count,
                "failed_count": failed_count,
                "failure_rate_pct": round((failed_count / len(transactions)) * 100, 1),
                "settled_volume_usd_equiv": total_volume,
            },
        ),
        Report(
            name="Gateway Failure Breakdown",
            period="last_30_days",
            created_by=users[2].id,  # admin
            created_at=now - timedelta(days=1),
            data={
                "top_failure_codes": failure_codes,
                "highlight_transaction_id": transactions[0].id,
            },
        ),
    ]
    db.add_all(reports)
    db.commit()

    event_count = sum(len(tx.events) for tx in transactions)
    return {
        "users": len(users),
        "products": len(products),
        "transactions": len(transactions),
        "failed_transactions": failed_count,
        "events": event_count,
        "reports": len(reports),
    }


def main() -> None:
    """CLI entrypoint for `python -m app.seed`."""
    with SessionLocal() as db:
        summary = seed_database(db)
    print(f"Seed complete: {summary}")


if __name__ == "__main__":
    main()
