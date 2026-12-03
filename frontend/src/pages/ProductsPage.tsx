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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Products
          </h1>
          <p className="text-xs text-slate-400">
            Select 2 to 4 products to inspect them side by side
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">
            {selectedProductIds.length} selected
          </span>
          <button
            type="button"
            data-testid="clear-product-selection"
            disabled={selectedProductIds.length === 0}
            onClick={() => selectProducts([])}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            data-testid="compare-products-button"
            disabled={compareDisabled}
            title={compareTooltip}
            onClick={() => void openComparison()}
            className="rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {comparisonLoading ? "Comparing..." : "Compare Selected"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="products-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {comparisonError && (
        <div
          role="alert"
          data-testid="comparison-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {comparisonError}
        </div>
      )}

      {comparisonOpen && (
        <section
          data-testid="comparison-view"
          className="rounded-xl border border-sky-500/30 bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Product Comparison
            </h2>
            <button
              type="button"
              data-testid="close-comparison"
              onClick={closeComparison}
              className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Close Comparison
            </button>
          </div>

          {comparisonLoading ? (
            <div className="text-xs text-slate-400">Loading comparison...</div>
          ) : comparisonResult ? (
            <div className="overflow-x-auto">
              <table
                data-testid="comparison-table"
                className="w-full text-left text-xs border-collapse"
              >
                <thead>
                  <tr className="border-b border-slate-800 text-slate-300">
                    <th className="py-2.5 pr-4 text-slate-400">Attribute</th>
                    {comparisonResult.products.map((product) => (
                      <th key={product.id} className="py-2.5 px-4 font-semibold text-white">
                        {product.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  <tr>
                    <td className="py-2.5 pr-4 text-slate-400">Category</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-slate-200">
                        {p.category}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-slate-400">Price</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-slate-200">
                        ${p.price.toFixed(2)}{" "}
                        {p.id === comparisonResult.lowest_price_id && (
                          <span className="ml-1 text-[10px] text-emerald-300 font-semibold">
                            (Lowest)
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-slate-400">Rating</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-slate-200">
                        {p.rating.toFixed(1)} / 5{" "}
                        {p.id === comparisonResult.highest_rated_id && (
                          <span className="ml-1 text-[10px] text-sky-300 font-semibold">
                            (Top Rated)
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-slate-400">Stock</td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-slate-200">
                        {p.stock} units
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 text-slate-400 align-top">
                      Features
                    </td>
                    {comparisonResult.products.map((p) => (
                      <td key={p.id} className="py-2.5 px-4 text-slate-300">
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
          className="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400"
        >
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <div
          data-testid="products-empty"
          className="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400"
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
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  checked
                    ? "border-sky-500/60 bg-sky-500/5"
                    : "border-slate-800 bg-slate-900"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-sky-400">
                      {product.category}
                    </div>
                    <h2 className="text-sm font-semibold text-white">
                      {product.name}
                    </h2>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid={`product-checkbox-${product.id}`}
                      checked={checked}
                      onChange={() => toggleProductSelection(product.id)}
                      className="rounded border-slate-600 bg-slate-950 text-sky-500"
                    />
                    Compare
                  </label>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="text-base font-semibold text-white">
                    ${product.price.toFixed(2)}
                  </span>
                  <span>
                    ★ {product.rating.toFixed(1)} · {product.stock} in stock
                  </span>
                </div>

                <ul className="space-y-1 text-xs text-slate-400 list-disc pl-4">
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
