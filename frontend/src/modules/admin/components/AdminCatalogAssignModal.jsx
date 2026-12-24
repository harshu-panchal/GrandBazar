import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Plus, Package, Boxes, RotateCw } from 'lucide-react';
import { adminApi } from '../services/adminApi';
import { useToast } from '@shared/components/ui/Toast';
import { getProductImageUrl, handleProductImageError } from '@core/utils/imageUtils';

// Lets an admin assign admin-created master-catalog products or bundles
// directly into a seller's store, the same way a seller does it for themselves,
// without needing the seller to be the one logged in.
const AdminCatalogAssignModal = ({ storeId, onClose, onAssigned }) => {
  const { showToast } = useToast();
  const [tab, setTab] = useState('products');

  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [draft, setDraft] = useState({}); // catalogProductId -> { price, stock }
  const [claimingId, setClaimingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isBulkAdding, setIsBulkAdding] = useState(false);

  const [bundles, setBundles] = useState([]);
  const [isLoadingBundles, setIsLoadingBundles] = useState(true);
  const [selectedBundleIds, setSelectedBundleIds] = useState([]);
  const [isImporting, setIsImporting] = useState(false);

  const loadItems = async () => {
    setIsLoadingItems(true);
    try {
      const response = await adminApi.getCatalogProductsForStore(storeId, { search, limit: 50 });
      const payload = response.data.result || {};
      setItems(Array.isArray(payload.items) ? payload.items : []);
      setSelectedIds([]);
    } catch (error) {
      showToast('Failed to load master catalog', 'error');
    } finally {
      setIsLoadingItems(false);
    }
  };

  const loadBundles = async () => {
    setIsLoadingBundles(true);
    try {
      const response = await adminApi.getAvailableCatalogBundlesForStore(storeId);
      const payload = response.data.result || {};
      setBundles(Array.isArray(payload.bundles) ? payload.bundles : []);
    } catch (error) {
      setBundles([]);
    } finally {
      setIsLoadingBundles(false);
    }
  };

  useEffect(() => {
    if (tab === 'products') loadItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (tab !== 'products') return;
    const t = setTimeout(loadItems, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (tab === 'bundles') loadBundles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const updateDraft = (id, field, value) => {
    setDraft((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };

  const handleClaim = async (item) => {
    const id = item._id || item.id;
    const rawPrice = draft[id]?.price;
    const rawStock = draft[id]?.stock;
    const price = rawPrice !== undefined && rawPrice !== '' ? Number(rawPrice) : 0;
    const stock = rawStock !== undefined && rawStock !== '' ? Number(rawStock) : 0;
    if (isNaN(price) || price < 0) {
      showToast('Price cannot be negative', 'error');
      return;
    }
    if (isNaN(stock) || stock < 0) {
      showToast('Stock cannot be negative', 'error');
      return;
    }
    setClaimingId(id);
    try {
      await adminApi.claimCatalogProductForStore(storeId, { catalogProductId: id, price, stock });
      showToast(
        price > 0
          ? `${item.name} added to the seller's store`
          : `${item.name} added to "Set prices to publish"`,
        'success',
      );
      setItems((prev) => prev.map((it) => ((it._id || it.id) === id ? { ...it, isClaimed: true } : it)));
      onAssigned?.();
    } catch (error) {
      showToast(error.response?.data?.message || 'Failed to add product', 'error');
    } finally {
      setClaimingId(null);
    }
  };

  const claimableItems = items.filter((it) => !it.isClaimed);

  const toggleSelectItem = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((e) => e !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) =>
      prev.length === claimableItems.length
        ? []
        : claimableItems.map((it) => it._id || it.id),
    );
  };

  const handleBulkAdd = async () => {
    const products = [];
    for (const id of selectedIds) {
      const rawPrice = draft[id]?.price;
      const rawStock = draft[id]?.stock;
      const price = rawPrice !== undefined && rawPrice !== '' ? Number(rawPrice) : 0;
      const stock = rawStock !== undefined && rawStock !== '' ? Number(rawStock) : 0;
      const item = items.find((it) => (it._id || it.id) === id);
      if (isNaN(price) || price < 0 || isNaN(stock) || stock < 0) {
        showToast(`Price and stock cannot be negative for "${item?.name || id}"`, 'error');
        return;
      }
      products.push({ catalogProductId: id, price, stock, name: item?.name });
    }
    setIsBulkAdding(true);
    try {
      const response = await adminApi.bulkClaimCatalogProductsForStore(storeId, products);
      showToast(response.data.message || `${products.length} products added to the seller's store`, 'success');
      const claimedSet = new Set(selectedIds);
      setItems((prev) => prev.map((it) => (claimedSet.has(it._id || it.id) ? { ...it, isClaimed: true } : it)));
      setSelectedIds([]);
      onAssigned?.();
    } catch (error) {
      showToast(error.response?.data?.message || 'Failed to add products', 'error');
    } finally {
      setIsBulkAdding(false);
    }
  };

  const toggleBundle = (bundleId) => {
    const id = String(bundleId);
    setSelectedBundleIds((prev) => (prev.includes(id) ? prev.filter((e) => e !== id) : [...prev, id]));
  };

  const handleImportBundles = async () => {
    if (!selectedBundleIds.length) return;
    setIsImporting(true);
    try {
      const response = await adminApi.importCatalogBundlesForStore(storeId, selectedBundleIds);
      showToast(response.data.message || 'Bundle imported as drafts for this seller', 'success');
      setSelectedBundleIds([]);
      await loadBundles();
      onAssigned?.();
    } catch (error) {
      showToast(error.response?.data?.message || 'Failed to import bundle', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900">Add from Master Catalog</h3>
            <p className="text-xs text-slate-500 mt-0.5">Assign admin-created products or bundles directly into this seller's store.</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2 px-5 pt-4 shrink-0">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${tab === 'products' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            <Package className="h-3.5 w-3.5" /> Catalog Products
          </button>
          <button
            type="button"
            onClick={() => setTab('bundles')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${tab === 'bundles' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            <Boxes className="h-3.5 w-3.5" /> Catalogue Bundles
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'products' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search master catalog products..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                </div>
                {claimableItems.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="shrink-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    {selectedIds.length === claimableItems.length ? 'Deselect All' : 'Select All'}
                  </button>
                )}
              </div>

              {selectedIds.length > 0 && (
                <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
                  <p className="text-xs text-slate-600">{selectedIds.length} selected — price &amp; stock are optional (defaults to "Set prices to publish").</p>
                  <button
                    type="button"
                    onClick={handleBulkAdd}
                    disabled={isBulkAdding}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800 disabled:opacity-50 shrink-0"
                  >
                    {isBulkAdding ? <RotateCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Add {selectedIds.length} products
                  </button>
                </div>
              )}

              {isLoadingItems ? (
                <div className="flex items-center justify-center py-12">
                  <RotateCw className="h-5 w-5 text-slate-300 animate-spin" />
                </div>
              ) : items.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-12">No catalog products found.</p>
              ) : (
                items.map((item) => {
                  const id = item._id || item.id;
                  return (
                    <div key={id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100">
                      {!item.isClaimed && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(id)}
                          onChange={() => toggleSelectItem(id)}
                          className="shrink-0"
                        />
                      )}
                      <img
                        src={getProductImageUrl(item.mainImage)}
                        onError={handleProductImageError}
                        alt={item.name}
                        className="h-12 w-12 rounded-lg object-cover bg-slate-50 border border-slate-100 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{item.name}</p>
                        <p className="text-[10px] text-slate-500 truncate">{item.categoryId?.name || 'Category'}{item.brand ? ` · ${item.brand}` : ''}</p>
                      </div>
                      {item.isClaimed ? (
                        <span className="text-[10px] font-bold uppercase text-slate-400 px-2.5 py-1.5 bg-slate-100 rounded-lg shrink-0">Already Added</span>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            placeholder="Price"
                            value={draft[id]?.price ?? ''}
                            onChange={(e) => updateDraft(id, 'price', e.target.value)}
                            className="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-slate-900/10"
                          />
                          <input
                            type="number"
                            placeholder="Stock"
                            value={draft[id]?.stock ?? ''}
                            onChange={(e) => updateDraft(id, 'stock', e.target.value)}
                            className="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-slate-900/10"
                          />
                          <button
                            type="button"
                            onClick={() => handleClaim(item)}
                            disabled={claimingId === id}
                            className="flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {isLoadingBundles ? (
                <div className="flex items-center justify-center py-12">
                  <RotateCw className="h-5 w-5 text-slate-300 animate-spin" />
                </div>
              ) : bundles.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-12">No bundles available for this store's categories.</p>
              ) : (
                <>
                  {bundles.map((bundle) => {
                    const bundleId = String(bundle.id || bundle._id);
                    const checked = selectedBundleIds.includes(bundleId);
                    return (
                      <label
                        key={bundleId}
                        className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer ${checked ? 'border-slate-300 bg-slate-50' : 'border-slate-100'}`}
                      >
                        <input type="checkbox" checked={checked} onChange={() => toggleBundle(bundleId)} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800">{bundle.name}</p>
                          <p className="text-[10px] text-slate-500">
                            {bundle.isComposite ? `Bundle of ${bundle.childBundleCount || bundle.childBundleIds?.length || 0} packs · ` : ''}
                            {bundle.subcategoryNames?.length
                              ? `${bundle.subcategoryNames.slice(0, 3).join(", ")}${bundle.subcategoryNames.length > 3 ? ` +${bundle.subcategoryNames.length - 3}` : ""}`
                              : bundle.headerName} · {bundle.productCount || 0} products
                          </p>
                        </div>
                      </label>
                    );
                  })}
                  <p className="text-[11px] text-slate-400">Imported bundle products land as drafts — the seller (or you) still needs to set prices to publish them.</p>
                  <button
                    type="button"
                    onClick={handleImportBundles}
                    disabled={!selectedBundleIds.length || isImporting}
                    className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isImporting ? <RotateCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Import selected
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default AdminCatalogAssignModal;
