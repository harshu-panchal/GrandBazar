import React, { useEffect, useMemo, useState } from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Modal from "@shared/components/ui/Modal";
import { adminApi } from "../services/adminApi";
import { toast } from "sonner";
import {
  HiOutlinePlus,
  HiOutlineArrowPath,
  HiOutlinePencilSquare,
  HiOutlineTrash,
  HiOutlineInboxStack,
  HiOutlineXMark,
  HiOutlineMagnifyingGlass,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";

const emptyForm = {
  name: "",
  description: "",
  subcategoryIds: [],
  catalogProductIds: [],
  childBundleIds: [],
  isActive: true,
};

const CatalogBundleManagement = () => {
  const [bundles, setBundles] = useState([]);
  const [allBaseBundles, setAllBaseBundles] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingProducts, setIsLoadingProducts] = useState(false);
  const [isLoadingChildBundles, setIsLoadingChildBundles] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [bundleMode, setBundleMode] = useState("products"); // "products" | "composite"
  const [editingBundle, setEditingBundle] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [filterHeaderId, setFilterHeaderId] = useState("all");
  const [filterSubcategoryId, setFilterSubcategoryId] = useState("all");
  const [bundleSearch, setBundleSearch] = useState("");
  const [subcategorySearch, setSubcategorySearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [childBundleSearch, setChildBundleSearch] = useState("");

  const loadHeaders = async () => {
    const response = await adminApi.getCategoryTree();
    const tree = response.data.results || response.data.result || [];
    setHeaders(Array.isArray(tree) ? tree : []);
  };

  const { subcategoryGroups, allSubcategories, subcategoryById } = useMemo(() => {
    const groups = [];
    const flat = [];
    const byId = new Map();

    for (const header of headers) {
      const headerId = String(header._id || header.id || "");
      const headerName = header.name || "Header";
      for (const category of header.children || []) {
        const categoryId = String(category._id || category.id || "");
        const categoryName = category.name || "Category";
        const subs = [];
        for (const sub of category.children || []) {
          const id = String(sub._id || sub.id || "");
          if (!id) continue;
          const item = {
            id,
            name: sub.name || "Sub-category",
            categoryId,
            categoryName,
            headerId,
            headerName,
          };
          subs.push(item);
          flat.push(item);
          byId.set(id, item);
        }
        if (subs.length) {
          groups.push({ headerId, headerName, categoryId, categoryName, subcategories: subs });
        }
      }
    }

    return { subcategoryGroups: groups, allSubcategories: flat, subcategoryById: byId };
  }, [headers]);

  const filterSubcategoryOptions = useMemo(() => {
    if (filterHeaderId === "all") return allSubcategories;
    return allSubcategories.filter((s) => s.headerId === String(filterHeaderId));
  }, [allSubcategories, filterHeaderId]);

  const loadBundles = async () => {
    setIsLoading(true);
    try {
      const params = {};
      if (filterHeaderId !== "all") params.headerId = filterHeaderId;
      if (filterSubcategoryId !== "all") params.subcategoryId = filterSubcategoryId;
      const response = await adminApi.getCatalogBundles(Object.keys(params).length ? params : undefined);
      const list = response.data.result || response.data.results || [];
      setBundles(Array.isArray(list) ? list : []);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load catalog bundles");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHeaders();
  }, []);

  useEffect(() => {
    loadBundles();
  }, [filterHeaderId, filterSubcategoryId]);

  useEffect(() => {
    if (!isModalOpen) return;
    const subIds = formData.subcategoryIds;
    if (!subIds.length) {
      setCatalogProducts([]);
      setIsLoadingProducts(false);
      return;
    }

    let cancelled = false;
    const fetchAllProducts = async () => {
      setIsLoadingProducts(true);
      try {
        const subParam = subIds.join(",");
        const firstRes = await adminApi.getCatalogProducts({
          subcategoryIds: subParam,
          limit: 100,
          page: 1,
          status: "active",
        });
        const firstPayload = firstRes.data.result || {};
        const items = [...(firstPayload.items || [])];
        const totalPages = Math.min(Number(firstPayload.totalPages || 1), 10);

        if (totalPages > 1) {
          const rest = await Promise.all(
            Array.from({ length: totalPages - 1 }, (_, i) =>
              adminApi.getCatalogProducts({
                subcategoryIds: subParam,
                limit: 100,
                page: i + 2,
                status: "active",
              }),
            ),
          );
          for (const res of rest) {
            items.push(...(res.data.result?.items || []));
          }
        }

        if (!cancelled) {
          setCatalogProducts(items);
        }
      } catch (error) {
        if (!cancelled) {
          setCatalogProducts([]);
          toast.error("Failed to load catalog products for selected sub-categories");
        }
      } finally {
        if (!cancelled) setIsLoadingProducts(false);
      }
    };

    fetchAllProducts();
    return () => {
      cancelled = true;
    };
  }, [isModalOpen, bundleMode, formData.subcategoryIds]);

  useEffect(() => {
    if (!isModalOpen || bundleMode !== "composite") return;
    let cancelled = false;
    const fetchBaseBundles = async () => {
      setIsLoadingChildBundles(true);
      try {
        const response = await adminApi.getCatalogBundles();
        const list = response.data.result || response.data.results || [];
        if (!cancelled) {
          setAllBaseBundles(
            (Array.isArray(list) ? list : []).filter(
              (b) => !(b.isComposite || (b.childBundleIds && b.childBundleIds.length > 0)),
            ),
          );
        }
      } catch {
        if (!cancelled) setAllBaseBundles([]);
      } finally {
        if (!cancelled) setIsLoadingChildBundles(false);
      }
    };
    fetchBaseBundles();
    return () => {
      cancelled = true;
    };
  }, [isModalOpen, bundleMode]);

  const filteredSubcategoryGroups = useMemo(() => {
    const term = subcategorySearch.trim().toLowerCase();
    if (!term) return subcategoryGroups;
    return subcategoryGroups
      .map((group) => {
        const groupMatches =
          group.headerName.toLowerCase().includes(term) ||
          group.categoryName.toLowerCase().includes(term);
        const matchingSubs = groupMatches
          ? group.subcategories
          : group.subcategories.filter((s) => s.name.toLowerCase().includes(term));
        return matchingSubs.length ? { ...group, subcategories: matchingSubs } : null;
      })
      .filter(Boolean);
  }, [subcategoryGroups, subcategorySearch]);

  const filteredBundles = useMemo(() => {
    const term = bundleSearch.trim().toLowerCase();
    if (!term) return bundles;
    return bundles.filter(
      (b) =>
        String(b.name || "").toLowerCase().includes(term) ||
        String(b.code || "").toLowerCase().includes(term) ||
        (b.subcategoryNames || []).some((n) => String(n).toLowerCase().includes(term)),
    );
  }, [bundles, bundleSearch]);

  const filteredCatalogProducts = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!term) return catalogProducts;
    return catalogProducts.filter(
      (product) =>
        String(product.name || "").toLowerCase().includes(term) ||
        String(product.code || "").toLowerCase().includes(term) ||
        String(product.subcategoryId?.name || "").toLowerCase().includes(term),
    );
  }, [catalogProducts, productSearch]);

  const eligibleChildBundles = useMemo(() => {
    const editId = editingBundle ? String(editingBundle.id || editingBundle._id) : null;
    const list = allBaseBundles.filter((b) => String(b.id || b._id) !== editId);
    const term = childBundleSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (b) =>
        String(b.name || "").toLowerCase().includes(term) ||
        String(b.code || "").toLowerCase().includes(term) ||
        (b.subcategoryNames || []).some((n) => String(n).toLowerCase().includes(term)),
    );
  }, [allBaseBundles, editingBundle, childBundleSearch]);

  const compositeSummary = useMemo(() => {
    const selectedSet = new Set(formData.childBundleIds.map(String));
    const selected = allBaseBundles.filter((b) => selectedSet.has(String(b.id || b._id)));
    const uniqueProductIds = new Set(selected.flatMap((b) => b.catalogProductIds || []).map(String));
    const combinedSubcategories = [...new Set(selected.flatMap((b) => b.subcategoryNames || []))];
    return {
      bundleCount: selected.length,
      productCount: uniqueProductIds.size,
      subcategories: combinedSubcategories,
    };
  }, [allBaseBundles, formData.childBundleIds]);

  const openCreateModal = (mode = "products") => {
    setEditingBundle(null);
    setBundleMode(mode);
    setFormData(emptyForm);
    setSubcategorySearch("");
    setProductSearch("");
    setChildBundleSearch("");
    setIsModalOpen(true);
  };

  const openEditModal = async (bundle) => {
    setEditingBundle(bundle);
    const isComposite = Boolean(bundle.isComposite || (bundle.childBundleIds && bundle.childBundleIds.length > 0));
    setBundleMode(isComposite ? "composite" : "products");

    let initialSubIds = (bundle.subcategoryIds || []).map(String).filter(Boolean);
    const initialProductIds = (bundle.catalogProductIds || []).map(String).filter(Boolean);
    const initialChildIds = (bundle.childBundleIds || []).map(String).filter(Boolean);

    if (!isComposite && !initialSubIds.length && initialProductIds.length) {
      try {
        const res = await adminApi.getCatalogBundleById(bundle.id || bundle._id);
        const products = res.data?.result?.products || [];
        initialSubIds = [
          ...new Set(
            products
              .map((p) => String(p.subcategoryId?._id || p.subcategoryId || ""))
              .filter(Boolean),
          ),
        ];
      } catch {
        // fallback: leave empty for admin to choose
      }
    }

    setFormData({
      name: bundle.name || "",
      description: bundle.description || "",
      subcategoryIds: initialSubIds,
      catalogProductIds: initialProductIds,
      childBundleIds: initialChildIds,
      isActive: bundle.isActive !== false,
    });
    setSubcategorySearch("");
    setProductSearch("");
    setChildBundleSearch("");
    setIsModalOpen(true);
  };

  const updateSubcategorySelection = (nextSubIds) => {
    const allowedSet = new Set(nextSubIds.map(String));
    const productSubMap = new Map(
      catalogProducts.map((p) => [
        String(p._id || p.id),
        String(p.subcategoryId?._id || p.subcategoryId || ""),
      ]),
    );
    setFormData((prev) => ({
      ...prev,
      subcategoryIds: Array.from(allowedSet),
      catalogProductIds: prev.catalogProductIds.filter((pid) => {
        const subId = productSubMap.get(String(pid));
        return !subId || allowedSet.has(subId);
      }),
    }));
  };

  const toggleSubcategorySelection = (subId) => {
    const id = String(subId);
    const selected = new Set(formData.subcategoryIds.map(String));
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    updateSubcategorySelection(Array.from(selected));
  };

  const toggleGroupSubcategories = (group) => {
    const groupIds = group.subcategories.map((s) => s.id);
    const selected = new Set(formData.subcategoryIds.map(String));
    const allSelected = groupIds.every((id) => selected.has(id));
    if (allSelected) {
      groupIds.forEach((id) => selected.delete(id));
    } else {
      groupIds.forEach((id) => selected.add(id));
    }
    updateSubcategorySelection(Array.from(selected));
  };

  const toggleProductSelection = (productId) => {
    const id = String(productId);
    setFormData((prev) => {
      const selected = new Set(prev.catalogProductIds.map(String));
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      return { ...prev, catalogProductIds: Array.from(selected) };
    });
  };

  const toggleSelectAllFilteredProducts = () => {
    const filteredIds = filteredCatalogProducts.map((p) => String(p._id || p.id));
    const selected = new Set(formData.catalogProductIds.map(String));
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));
    if (allSelected) {
      filteredIds.forEach((id) => selected.delete(id));
    } else {
      filteredIds.forEach((id) => selected.add(id));
    }
    setFormData((prev) => ({ ...prev, catalogProductIds: Array.from(selected) }));
  };

  const toggleChildBundleSelection = (bundleId) => {
    const id = String(bundleId);
    setFormData((prev) => {
      const selected = new Set(prev.childBundleIds.map(String));
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      return { ...prev, childBundleIds: Array.from(selected) };
    });
  };

  const toggleSelectAllChildBundles = () => {
    const filteredIds = eligibleChildBundles.map((b) => String(b.id || b._id));
    const selected = new Set(formData.childBundleIds.map(String));
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));
    if (allSelected) {
      filteredIds.forEach((id) => selected.delete(id));
    } else {
      filteredIds.forEach((id) => selected.add(id));
    }
    setFormData((prev) => ({ ...prev, childBundleIds: Array.from(selected) }));
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Bundle name is required");
      return;
    }

    if (bundleMode === "composite") {
      if (!formData.childBundleIds.length) {
        toast.error("Select at least one existing catalog bundle");
        return;
      }
    } else if (!formData.subcategoryIds.length || !formData.catalogProductIds.length) {
      toast.error("At least one sub-category and one catalog product are required");
      return;
    }

    setIsSaving(true);
    try {
      const payload = bundleMode === "composite"
        ? {
            name: formData.name.trim(),
            description: formData.description.trim(),
            childBundleIds: formData.childBundleIds,
            isActive: formData.isActive,
          }
        : {
            name: formData.name.trim(),
            description: formData.description.trim(),
            subcategoryIds: formData.subcategoryIds,
            catalogProductIds: formData.catalogProductIds,
            childBundleIds: [],
            isActive: formData.isActive,
          };

      if (editingBundle) {
        await adminApi.updateCatalogBundle(editingBundle.id || editingBundle._id, payload);
        toast.success("Catalog bundle updated");
      } else {
        await adminApi.createCatalogBundle(payload);
        toast.success(bundleMode === "composite" ? "Bundle of bundles created" : "Catalog bundle created");
      }

      setIsModalOpen(false);
      await loadBundles();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save catalog bundle");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (bundle) => {
    if (!window.confirm(`Permanently delete bundle "${bundle.name}"? This cannot be undone.`)) return;
    try {
      await adminApi.deleteCatalogBundle(bundle.id || bundle._id);
      toast.success("Catalog bundle deleted");
      await loadBundles();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete bundle");
    }
  };

  return (
    <div className="ds-section-spacing pb-16">
      {!isModalOpen ? (
        <>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="ds-h1 flex items-center gap-2">
            Catalog List
            <Badge variant="info" className="text-[9px] uppercase">Starter Packs</Badge>
          </h1>
          <p className="ds-description mt-1">
            Curate multi sub-category starter catalogues that approved shops can import in one click.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => openCreateModal("composite")}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-slate-900 rounded-xl text-sm font-bold transition-colors"
          >
            <HiOutlineInboxStack className="h-4 w-4" />
            Create Bundle of Bundles
          </button>
          <button
            onClick={() => openCreateModal("products")}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-black text-white rounded-xl text-sm font-bold"
          >
            <HiOutlinePlus className="h-4 w-4" />
            Create Catalog
          </button>
        </div>
      </div>

      <Card className="border-none shadow-sm ring-1 ring-slate-100 p-4">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="flex flex-col sm:flex-row gap-3 flex-1">
            <div className="relative flex-1 max-w-sm">
              <HiOutlineMagnifyingGlass className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bundleSearch}
                onChange={(e) => setBundleSearch(e.target.value)}
                placeholder="Search bundles by ID or name..."
                className="w-full pl-9 pr-4 py-2.5 bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 outline-none"
              />
            </div>
            <select
              value={filterHeaderId}
              onChange={(e) => {
                setFilterHeaderId(e.target.value);
                setFilterSubcategoryId("all");
              }}
              className="px-4 py-2.5 bg-slate-50 rounded-xl text-xs font-bold text-slate-700 outline-none"
            >
              <option value="all">All headers</option>
              {headers.map((header) => (
                <option key={header._id || header.id} value={header._id || header.id}>
                  {header.name}
                </option>
              ))}
            </select>
            <select
              value={filterSubcategoryId}
              onChange={(e) => setFilterSubcategoryId(e.target.value)}
              className="px-4 py-2.5 bg-slate-50 rounded-xl text-xs font-bold text-slate-700 outline-none"
            >
              <option value="all">All sub-categories</option>
              {filterSubcategoryOptions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name} ({sub.categoryName})
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={loadBundles}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white ring-1 ring-slate-200 rounded-xl text-xs font-bold text-slate-600"
          >
            <HiOutlineArrowPath className={cn("h-4 w-4", isLoading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </Card>

      <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50/50 border-b border-slate-100">
                <th className="ds-table-header-cell px-6">Bundle</th>
                <th className="ds-table-header-cell px-6">Sub-Categories</th>
                <th className="ds-table-header-cell px-6">Products</th>
                <th className="ds-table-header-cell px-6">Status</th>
                <th className="ds-table-header-cell px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {isLoading ? (
                <tr>
                  <td colSpan="5" className="px-6 py-16 text-center text-sm text-slate-500">
                    Loading catalog bundles...
                  </td>
                </tr>
              ) : filteredBundles.length ? (
                filteredBundles.map((bundle) => (
                  <tr key={bundle.id || bundle._id} className="hover:bg-slate-50/40">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        {bundle.code && (
                          <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                            {bundle.code}
                          </span>
                        )}
                        <p className="text-sm font-bold text-slate-900">{bundle.name}</p>
                        {(bundle.isComposite || (bundle.childBundleIds && bundle.childBundleIds.length > 0)) && (
                          <Badge variant="info" className="text-[10px]">
                            Bundle of {bundle.childBundleCount || bundle.childBundleIds?.length || 0}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{bundle.description || "No description"}</p>
                      {Array.isArray(bundle.childBundles) && bundle.childBundles.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {bundle.childBundles.map((cb) => (
                            <span
                              key={cb.id}
                              className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                            >
                              {cb.code ? `${cb.code} ` : ""}{cb.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {Array.isArray(bundle.subcategoryNames) && bundle.subcategoryNames.length ? (
                        <div className="flex flex-wrap items-center gap-1 max-w-xs">
                          {bundle.subcategoryNames.slice(0, 3).map((subName, idx) => (
                            <Badge key={`${bundle.id}-sub-${idx}`} variant="gray" className="text-[11px]">
                              {subName}
                            </Badge>
                          ))}
                          {bundle.subcategoryNames.length > 3 && (
                            <span className="text-[11px] font-semibold text-slate-500">
                              +{bundle.subcategoryNames.length - 3} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm font-semibold text-slate-700">{bundle.headerName}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant="gray">{bundle.productCount || 0} items</Badge>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant={bundle.isActive ? "success" : "warning"}>
                        {bundle.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openEditModal(bundle)}
                          className="h-9 w-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center"
                        >
                          <HiOutlinePencilSquare className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(bundle)}
                          className="h-9 w-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center"
                        >
                          <HiOutlineTrash className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5" className="px-6 py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <HiOutlineInboxStack className="h-10 w-10 text-slate-300" />
                      <p className="text-sm font-semibold text-slate-500">No catalog bundles yet</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-slate-900 mb-2"
              >
                ← Back to Catalog List
              </button>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                {editingBundle
                  ? (bundleMode === "composite" ? "Edit Bundle of Bundles" : "Edit Catalog Bundle")
                  : (bundleMode === "composite" ? "Create Bundle of Bundles" : "Create Catalog Bundle")}
              </h1>
            </div>
          </div>

          <Card className="border-none shadow-sm ring-1 ring-slate-100 p-6">
            <div className="space-y-4">
          {!editingBundle && (
            <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
              <button
                type="button"
                onClick={() => setBundleMode("products")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors",
                  bundleMode === "products" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                From Sub-Categories
              </button>
              <button
                type="button"
                onClick={() => setBundleMode("composite")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors",
                  bundleMode === "composite" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                Bundle of Bundles
              </button>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-slate-500 uppercase">Bundle name</label>
            <input
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              className="mt-1 w-full px-4 py-2.5 rounded-xl bg-slate-50 text-sm font-semibold outline-none"
              placeholder={bundleMode === "composite" ? "Supermarket Mega Pack" : "Grocery Starter Pack"}
            />
          </div>

          {bundleMode === "products" ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase">
                    Sub-categories ({formData.subcategoryIds.length} selected)
                  </label>
                  <div className="flex items-center gap-2">
                    {formData.subcategoryIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateSubcategorySelection([])}
                        className="text-xs font-bold text-rose-600 hover:text-rose-700"
                      >
                        Clear all
                      </button>
                    )}
                    <input
                      value={subcategorySearch}
                      onChange={(e) => setSubcategorySearch(e.target.value)}
                      placeholder="Search sub-categories..."
                      className="px-3 py-1.5 rounded-lg bg-slate-50 text-xs font-semibold outline-none"
                    />
                  </div>
                </div>

                {formData.subcategoryIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {formData.subcategoryIds.map((subId) => {
                      const sub = subcategoryById.get(String(subId));
                      return (
                        <span
                          key={subId}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                        >
                          {sub ? `${sub.name}` : subId}
                          <button
                            type="button"
                            onClick={() => toggleSubcategorySelection(subId)}
                            className="text-slate-400 hover:text-slate-700"
                            aria-label="Remove sub-category"
                          >
                            <HiOutlineXMark className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <div
                  data-lenis-prevent
                  className="max-h-96 overflow-y-auto overscroll-contain rounded-xl border border-slate-100 divide-y divide-slate-100"
                >
                  {filteredSubcategoryGroups.length ? (
                    filteredSubcategoryGroups.map((group) => {
                      const groupAllSelected = group.subcategories.every((s) =>
                        formData.subcategoryIds.includes(s.id),
                      );
                      return (
                        <div key={`${group.headerId}-${group.categoryId}`} className="p-2.5">
                          <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              {group.headerName} &rsaquo; {group.categoryName}
                            </p>
                            <button
                              type="button"
                              onClick={() => toggleGroupSubcategories(group)}
                              className="text-[11px] font-bold text-slate-600 hover:text-slate-900"
                            >
                              {groupAllSelected ? "Unselect all" : "Select all"}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                            {group.subcategories.map((sub) => {
                              const checked = formData.subcategoryIds.includes(sub.id);
                              return (
                                <label
                                  key={sub.id}
                                  className={cn(
                                    "flex items-center gap-2 rounded-lg px-2.5 py-2 cursor-pointer border text-xs font-semibold transition-colors",
                                    checked
                                      ? "border-slate-300 bg-slate-50 text-slate-900"
                                      : "border-transparent hover:bg-slate-50 text-slate-700",
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSubcategorySelection(sub.id)}
                                  />
                                  <span className="truncate">{sub.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="p-4 text-sm text-slate-500">No sub-categories found.</p>
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase">Description</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  rows={3}
                  className="mt-1 w-full px-4 py-2.5 rounded-xl bg-slate-50 text-sm font-semibold outline-none"
                  placeholder="Starter catalogue for grocery shops"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="bundleActive"
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData((prev) => ({ ...prev, isActive: e.target.checked }))}
                />
                <label htmlFor="bundleActive" className="text-sm font-semibold text-slate-700">
                  Active bundle
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <label className="text-xs font-bold text-slate-500 uppercase">
                    Catalog products ({formData.catalogProductIds.length} selected)
                  </label>
                  <div className="flex items-center gap-2">
                    {filteredCatalogProducts.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllFilteredProducts}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200"
                      >
                        {filteredCatalogProducts.every((p) => formData.catalogProductIds.includes(String(p._id || p.id)))
                          ? "Deselect all"
                          : `Select all (${filteredCatalogProducts.length})`}
                      </button>
                    )}
                    <input
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Search products..."
                      className="px-3 py-2 rounded-lg bg-slate-50 text-xs font-semibold outline-none"
                    />
                  </div>
                </div>
                <div
                  data-lenis-prevent
                  className="max-h-96 overflow-y-auto overscroll-contain rounded-xl border border-slate-100 divide-y divide-slate-50"
                >
                  {!formData.subcategoryIds.length ? (
                    <p className="p-4 text-sm text-slate-500">Select one or more sub-categories to load catalog products.</p>
                  ) : isLoadingProducts ? (
                    <p className="p-4 text-sm text-slate-500">Loading catalog products...</p>
                  ) : filteredCatalogProducts.length ? (
                    filteredCatalogProducts.map((product) => {
                      const productId = String(product._id || product.id);
                      const checked = formData.catalogProductIds.includes(productId);
                      return (
                        <label
                          key={productId}
                          className={cn(
                            "flex items-center gap-3 px-4 py-3 cursor-pointer",
                            checked && "bg-primary/5",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProductSelection(productId)}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-800 truncate">{product.name}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {product.subcategoryId?.name || "Sub-category"}
                              {product.categoryId?.name ? ` · ${product.categoryId.name}` : ""}
                            </p>
                          </div>
                        </label>
                      );
                    })
                  ) : (
                    <p className="p-4 text-sm text-slate-500">No active catalog products for the selected sub-categories.</p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase">Description</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  rows={2}
                  className="mt-1 w-full px-4 py-2.5 rounded-xl bg-slate-50 text-sm font-semibold outline-none"
                  placeholder="Combined pack of multiple starter bundles"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="bundleActive"
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData((prev) => ({ ...prev, isActive: e.target.checked }))}
                />
                <label htmlFor="bundleActive" className="text-sm font-semibold text-slate-700">
                  Active bundle
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <label className="text-xs font-bold text-slate-500 uppercase">
                    Select catalog bundles ({formData.childBundleIds.length} selected)
                  </label>
                  <div className="flex items-center gap-2">
                    {eligibleChildBundles.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllChildBundles}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200"
                      >
                        {eligibleChildBundles.every((b) => formData.childBundleIds.includes(String(b.id || b._id)))
                          ? "Deselect all"
                          : `Select all (${eligibleChildBundles.length})`}
                      </button>
                    )}
                    <input
                      value={childBundleSearch}
                      onChange={(e) => setChildBundleSearch(e.target.value)}
                      placeholder="Search bundles..."
                      className="px-3 py-2 rounded-lg bg-slate-50 text-xs font-semibold outline-none"
                    />
                  </div>
                </div>

                {compositeSummary.bundleCount > 0 && (
                  <div className="mb-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-1.5">
                    <p className="text-xs font-bold text-slate-800">
                      Combined: {compositeSummary.bundleCount} {compositeSummary.bundleCount === 1 ? "bundle" : "bundles"} · {compositeSummary.productCount} unique products
                    </p>
                    {compositeSummary.subcategories.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {compositeSummary.subcategories.map((subName, idx) => (
                          <span
                            key={`summary-sub-${idx}`}
                            className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200"
                          >
                            {subName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div
                  data-lenis-prevent
                  className="max-h-96 overflow-y-auto overscroll-contain rounded-xl border border-slate-100 divide-y divide-slate-50"
                >
                  {isLoadingChildBundles ? (
                    <p className="p-4 text-sm text-slate-500">Loading catalog bundles...</p>
                  ) : eligibleChildBundles.length ? (
                    eligibleChildBundles.map((b) => {
                      const bId = String(b.id || b._id);
                      const checked = formData.childBundleIds.includes(bId);
                      return (
                        <label
                          key={bId}
                          className={cn(
                            "flex items-center gap-3 px-4 py-3 cursor-pointer",
                            checked && "bg-primary/5",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChildBundleSelection(bId)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {b.code && (
                                <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-slate-100 text-slate-700">
                                  {b.code}
                                </span>
                              )}
                              <p className="text-sm font-semibold text-slate-800 truncate">{b.name}</p>
                              <Badge variant={b.isActive ? "success" : "warning"} className="text-[10px]">
                                {b.isActive ? "Active" : "Inactive"}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {b.subcategoryNames?.length ? b.subcategoryNames.join(", ") : b.headerName} · {b.productCount || 0} items
                            </p>
                          </div>
                        </label>
                      );
                    })
                  ) : (
                    <p className="p-4 text-sm text-slate-500">No individual catalog bundles available to combine.</p>
                  )}
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-600 bg-slate-100"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-black disabled:opacity-50"
            >
              {isSaving ? "Saving..." : editingBundle ? "Update Bundle" : "Create Bundle"}
            </button>
          </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default CatalogBundleManagement;
