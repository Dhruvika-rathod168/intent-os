from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth import ApiError, require_permission
from app.db import get_db
from app.models import Product, User
from app.schemas import ProductCompareOut, ProductCompareRequest, ProductOut

router = APIRouter(prefix="/products", tags=["products"])


@router.get("", response_model=list[ProductOut])
def list_products(
    category: Optional[str] = None,
    search: Optional[str] = None,
    _current_user: User = Depends(require_permission("view_products")),
    db: Session = Depends(get_db),
) -> list[Product]:
    """List products with optional category or text search filter."""
    stmt = select(Product)
    if category:
        stmt = stmt.where(Product.category.ilike(category.strip()))
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(pattern),
                Product.category.ilike(pattern),
            )
        )
    stmt = stmt.order_by(Product.id.asc())
    return list(db.scalars(stmt).all())


@router.post("/compare", response_model=ProductCompareOut)
def compare_products(
    payload: ProductCompareRequest,
    _current_user: User = Depends(require_permission("compare_products")),
    db: Session = Depends(get_db),
) -> ProductCompareOut:
    """Compare 2 to 4 products side by side."""
    unique_ids = list(dict.fromkeys(payload.ids))
    if len(unique_ids) < 2 or len(unique_ids) > 4:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Provide between 2 and 4 unique product IDs to compare.",
        )

    rows = list(db.scalars(select(Product).where(Product.id.in_(unique_ids))).all())
    by_id = {product.id: product for product in rows}
    missing = [pid for pid in unique_ids if pid not in by_id]
    if missing:
        raise ApiError(
            404,
            "NOT_FOUND",
            f"Product IDs not found: {', '.join(str(pid) for pid in missing)}.",
        )

    ordered = [by_id[pid] for pid in unique_ids]
    lowest_price = min(ordered, key=lambda p: p.price)
    highest_rated = max(ordered, key=lambda p: p.rating)

    return ProductCompareOut(
        products=[ProductOut.model_validate(p) for p in ordered],
        lowest_price_id=lowest_price.id,
        highest_rated_id=highest_rated.id,
        price_range={
            "min": min(p.price for p in ordered),
            "max": max(p.price for p in ordered),
        },
    )
