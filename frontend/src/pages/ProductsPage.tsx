import { useEffect } from "react";
import { AppShell } from "../components";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

export default function ProductsPage() {
  const userRole = useAuthStore((s) => s.user?.role);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const products = useAppStore((s) => s.products);
  const loading = useAppStore((s) => s.productsLoading);
  const error = useAppStore((s) => s.productsError);
  const selectedProductIds = useAppStore((s) => s.selectedProductIds);
  const comparisonOpen = useAppStore((s) => s.comparisonOpen);
  const comparisonResult = useAppStore((s) => s.comparisonResult);
  const comparisonLoading = useAppStore((s) => s.comparisonLoading);
  const comparisonError = useAppStore((s) => s.comparisonError);

  const loadProducts = useAppStore((s) => s.loadProducts);
  const toggleProductSelection = useAppStore((s) => s.toggleProductSelection);
  const selectProducts = useAppStore((s) => s.selectProducts);
  const openComparison = useAppStore((s) => s.openComparison);
  const closeComparison = useAppStore((s) => s.closeComparison);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts, userRole]);

  const canCompare = hasPermission("compare_products");
  const validSelectionCount =
    selectedProductIds.length >= 2 && selectedProductIds.length <= 4;
  const compareDisabled = !canCompare || !validSelectionCount || comparisonLoading;
  const compareTooltip = !canCompare
    ? "Requires permission: compare_products"
    : !validSelectionCount
      ? "Select 2 to 4 products to compare"
      : "Compare selected products";

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <h1 className="page-title">
            Products
          </h1>
          <p className="page-description">
            Select 2 to 4 products to inspect them side by side
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-text">
            {selectedProductIds.length} selected
          </span>
          <button
            type="button"
            data-testid="clear-product-selection"
            disabled={selectedProductIds.length === 0}
            onClick={() => selectProducts([])}
            className="ui-button px-3 py-2 text-xs disabled:opacity-40"
          >
            Clear
          </button>
          <button
            type="button"
            data-testid="compare-products-button"
            disabled={compareDisabled}
            title={compareTooltip}
            onClick={() => void openComparison()}
            className="ui-button ui-button-primary px-3.5 py-2 text-xs disabled:opacity-40"
          >
            {comparisonLoading ? "Comparing..." : "Compare Selected"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="products-error"
          className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
        >
          {error}
        </div>
      )}

      {comparisonError && (
        <div
          role="alert"
          data-testid="comparison-error"
          className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
        >
          {comparisonError}
        </div>
      )}

      {comparisonOpen && (
        <section
          data-testid="comparison-view"
          className="ui-card border-accent p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text">
              Product Comparison
            </h2>
            <button
              type="button"
              data-testid="close-comparison"
              onClick={closeComparison}
              className="ui-button px-3 py-1.5 text-xs"
            >
              Close Comparison
            </button>
          </div>

          {comparisonLoading ? (
            <div className="text-xs text-muted-text">Loading comparison...</div>
          ) : comparisonResult ? (
            <div className="overflow-x-auto">
              <table
                data-testid="comparison-table"
                className="ui-table border-collapse text-xs"
              >
                <thead>
                  <tr className="border-b border-border text-muted-text">
                    <th className="py-2.5 pr-4 text-muted-text">Attribute</th>
                    {comparisonResult.products.map((product) => (
                      <th key={product.id} className="py-2.5 px-4 font-semibold text-text">
                        {product.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="py-2.5 pr-4 text-muted-text">Category</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-text">
                        {p.category}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-muted-text">Price</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-text">
                        ${p.price.toFixed(2)}{" "}
                        {p.id === comparisonResult.lowest_price_id && (
                          <span className="ml-1 text-[10px] text-success-text font-semibold">
                            (Lowest)
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-muted-text">Rating</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-text">
                        {p.rating.toFixed(1)} / 5{" "}
                        {p.id === comparisonResult.highest_rated_id && (
                          <span className="ml-1 text-[10px] text-accent-text font-semibold">
                            (Top Rated)
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-muted-text">Stock</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-text">
                        {p.stock} units
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-muted-text align-top">
                      Features
                    </td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-muted-text">
                        <ul className="list-disc pl-4 space-y-0.5">
                          {(Array.isArray(p.features)
                            ? p.features
                            : Object.values(p.features)
                          ).map((feat, idx) => (
                            <li key={idx}>{String(feat)}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      )}

      {loading ? (
        <div
          data-testid="products-loading"
          className="ui-card p-8 text-center text-sm text-muted-text"
        >
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <div
          data-testid="products-empty"
          className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted-text"
        >
          No products available.
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {products.map((product) => {
            const checked = selectedProductIds.includes(product.id);
            const featureList = Array.isArray(product.features)
              ? product.features
              : Object.values(product.features);
            return (
              <div
                key={product.id}
                data-testid={`product-card-${product.id}`}
                className={`ui-card p-4 space-y-3 transition-colors ${
                  checked
                    ? "border-accent bg-accent-soft"
                    : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-accent-text">
                      {product.category}
                    </div>
                    <h2 className="text-sm font-semibold text-text">
                      {product.name}
                    </h2>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-muted-text cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid={`product-checkbox-${product.id}`}
                      checked={checked}
                      onChange={() => toggleProductSelection(product.id)}
                      className="rounded border-border bg-surface text-accent-text"
                    />
                    Compare
                  </label>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-text">
                  <span className="text-base font-semibold text-text">
                    ${product.price.toFixed(2)}
                  </span>
                  <span>
                    ★ {product.rating.toFixed(1)} · {product.stock} in stock
                  </span>
                </div>

                <ul className="space-y-1 text-xs text-muted-text list-disc pl-4">
                  {featureList.map((feature, idx) => (
                    <li key={idx}>{String(feature)}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}
    </AppShell>
  );
}
