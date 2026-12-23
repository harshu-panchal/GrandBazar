import React, { useState, useEffect, useMemo } from "react";
import PageHeader from "@shared/components/ui/PageHeader";
import { DashCard } from "@shared/components/dashboard/common";
import { adminApi } from "../services/adminApi";
import { toast } from "sonner";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Loader2,
  Tag,
  FileSpreadsheet,
} from "lucide-react";
import {
  HiOutlinePlus,
  HiOutlineCube,
  HiOutlineTrash,
  HiOutlinePhoto,
  HiOutlineArrowPath,
  HiOutlineXMark,
  HiOutlineChevronRight,
  HiOutlineCheckCircle,
  HiOutlineFolderOpen,
  HiOutlineSparkles,
} from "react-icons/hi2";
import Modal from "@shared/components/ui/Modal";
import Pagination from "@shared/components/ui/Pagination";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import axiosInstance from '@core/api/axios'; // Direct import for uploading images to media upload
import { getProductImageUrl, handleProductImageError } from '@core/utils/imageUtils';
import { BulkRatesModal, EditableCell, parsePercent } from "../components/RateControls";
import CatalogBulkUploadModal from "../components/CatalogBulkUploadModal";
import UnifiedProductForm from "@shared/components/product-form/UnifiedProductForm";
import { productPayload } from "@shared/components/product-form/productFormModel";

const WEIGHT_UNITS = ["kg", "gm", "pack", "lit", "ml", "box"];
const PRODUCT_DISCLAIMER_MAX = 1000;

const parseWeightField = (raw = "") => {
  const text = String(raw || "").trim();
  if (!text) return { weightValue: "", weightUnit: "kg" };

  const match = text.match(/^([\d.]+)\s*([a-zA-Z]+)?$/);
  if (!match) return { weightValue: text, weightUnit: "kg" };

  const value = match[1] || "";
  const unitRaw = String(match[2] || "kg").toLowerCase();
  const aliases = {
    kg: "kg",
    g: "gm",
    gm: "gm",
    gram: "gm",
    grams: "gm",
    pack: "pack",
    pkt: "pack",
    lit: "lit",
    l: "lit",
    litre: "lit",
    liter: "lit",
    ml: "ml",
    box: "box",
  };
  return {
    weightValue: value,
    weightUnit: aliases[unitRaw] || (WEIGHT_UNITS.includes(unitRaw) ? unitRaw : "kg"),
  };
};

const formatWeightField = (value, unit) => {
  const amount = String(value || "").trim();
  if (!amount) return "";
  const safeUnit = WEIGHT_UNITS.includes(unit) ? unit : "kg";
  return `${amount} ${safeUnit}`;
};

const makeBulkRow = () => ({
  id: Date.now() + Math.random(), name: "", description: "", brand: "", productDisclaimer: "",
  weightValue: "", weightUnit: "kg", unit: "", netQuantity: "", barcode: "", foodType: "",
  tags: "", searchSynonyms: "", localizedNames: "", hsnCode: "", gstStatus: "taxable", gstSlabOverride: "",
  legal: { inheritStoreFssai: true, fssaiLicenseNumber: "", fssaiLicenseExpiry: "", manufactureDate: "", expiryDate: "", batchNumber: "", countryOfOrigin: "India", manufacturerPacker: "", storageInstructions: "", ingredients: "", allergens: "", ageRestricted: false, prescriptionOnly: false },
  headerId: "", categoryId: "", subcategoryId: "", mainImage: "", galleryImages: [],
  applyCommission: false, adminCommission: "", isUploadingMain: false, isUploadingGallery: false,
});

const CatalogManagement = () => {
  const [catalogItems, setCatalogItems] = useState([]);
  const [categories, setCategories] = useState([]); // Tree format
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [selectedIds, setSelectedIds] = useState([]);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  
  // Tabs inside creation/edit: 'single' | 'bulk'
  const [activeTab, setActiveTab] = useState("single");
  const [modalTab, setModalTab] = useState("general");

  // Single Product Form Data
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    brand: "",
    productDisclaimer: "",
    weightValue: "",
    weightUnit: "kg",
    tags: "",
    alternativeNames: "",
    variantOptions: "",
    headerId: "",
    categoryId: "",
    subcategoryId: "",
    mainImage: "",
    galleryImages: [],
    applyCommission: false,
    adminCommission: "",
    syncToSellers: false,
  });

  // Bulk Products Rows
  const [bulkRows, setBulkRows] = useState([makeBulkRow()]);

  const fetchCategories = async () => {
    try {
      const response = await adminApi.getCategoryTree();
      if (response.data.success) {
        setCategories(response.data.results || response.data.result || []);
      }
    } catch (error) {
      console.error("Failed to fetch categories:", error);
    }
  };

  // --- Inline commission edit + bulk commission (catalogue items only carry commission) ---
  const toggleSelected = (id) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const toggleSelectAll = () =>
    setSelectedIds((prev) =>
      catalogItems.length > 0 && catalogItems.every((i) => prev.includes(i._id || i.id))
        ? []
        : catalogItems.map((i) => i._id || i.id),
    );

  // Blank turns the item's own commission off so it falls back to the category rate.
  const saveCatalogCommission = async (item, raw) => {
    const id = item._id || item.id;
    const blank = String(raw ?? "").trim() === "";
    const percent = blank ? 0 : parsePercent(raw);
    if (percent === null) {
      toast.error("Commission must be between 0 and 100");
      return false;
    }
    try {
      await adminApi.bulkUpdateCatalogCommission({
        ids: [id],
        applyCommission: !blank,
        adminCommission: percent,
      });
      setCatalogItems((prev) =>
        prev.map((c) =>
          (c._id || c.id) === id
            ? {
                ...c,
                applyCommission: !blank,
                adminCommission: percent,
                adminCommissionValue: percent,
                adminCommissionType: "percentage",
              }
            : c,
        ),
      );
      toast.success("Commission updated");
      return true;
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to update commission");
      return false;
    }
  };

  const handleBulkRatesSubmit = async (values) => {
    if (!values.commission) return false;
    try {
      await adminApi.bulkUpdateCatalogCommission({
        ids: [...selectedIds],
        applyCommission: values.commission.apply,
        adminCommission: values.commission.percent,
      });
      toast.success(
        `Updated ${selectedIds.length} catalog item${selectedIds.length === 1 ? "" : "s"}`,
      );
      fetchCatalog(page);
      return true;
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to update commission");
      return false;
    }
  };

  const fetchCatalog = async (requestedPage = 1) => {
    setIsLoading(true);
    setSelectedIds([]);
    try {
      const params = { page: requestedPage, limit: pageSize };
      if (searchTerm) params.search = searchTerm;
      if (filterCategory !== "all") params.categoryId = filterCategory;

      const response = await adminApi.getCatalogProducts(params);
      if (response.data.success) {
        const payload = response.data.result || {};
        setCatalogItems(payload.items || []);
        setTotal(payload.total || 0);
        setPage(payload.page || requestedPage);
      }
    } catch (error) {
      toast.error("Failed to fetch catalog items");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCatalog(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm, filterCategory, pageSize]);

  // Prevent background scrolling when any modal is open
  useEffect(() => {
    if (isModalOpen || isDeleteModalOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isModalOpen, isDeleteModalOpen]);

  // Image Upload helper using project's direct media uploader
  const uploadImageFile = async (file) => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await axiosInstance.post("/media/upload", fd, {
      headers: { "Content-Type": "multipart/form-data" }
    });
    if (res.data && res.data.success) {
      return res.data.result?.url || res.data.result?.secureUrl;
    }
    throw new Error("Upload failed");
  };

  // Single form image upload
  const handleSingleImageUpload = async (e, type) => {
    const file = e.target.files?.[0];
    if (!file) return;

    toast.loading("Uploading image...");
    try {
      const url = await uploadImageFile(file);
      if (type === "main") {
        setFormData(prev => ({ ...prev, mainImage: url }));
        toast.success("Main image uploaded successfully");
      } else {
        setFormData(prev => ({ ...prev, galleryImages: [...prev.galleryImages, url] }));
        toast.success("Gallery image added");
      }
    } catch (error) {
      toast.error("Failed to upload image");
    } finally {
      toast.dismiss();
    }
  };

  // Save Single Product
  const handleSaveSingle = async () => {
    if (!formData.name || !formData.description || !formData.mainImage || !formData.headerId || !formData.categoryId || !formData.subcategoryId) {
      toast.error("Please fill in all required fields, categories, and main image.");
      return;
    }

    setIsSaving(true);
    try {
      const applyCommission = !!formData.applyCommission;
      const commissionValue = applyCommission
        ? Math.max(0, Number(formData.adminCommission) || 0)
        : 0;
      const payload = {
        ...formData,
        weight: formatWeightField(formData.weightValue, formData.weightUnit),
        tags: formData.tags.split(",").map(t => t.trim()).filter(Boolean),
        alternativeNames: formData.alternativeNames.split(",").map(n => n.trim()).filter(Boolean),
        variants: formData.variantOptions.split(",").map(v => v.trim()).filter(Boolean).map(name => ({ name })),
        applyCommission,
        adminCommission: commissionValue,
        adminCommissionValue: commissionValue,
        adminCommissionType: "percentage",
      };
      delete payload.weightValue;
      delete payload.weightUnit;
      delete payload.variantOptions;

      if (editingItem) {
        await adminApi.updateCatalogProduct(editingItem._id || editingItem.id, payload);
        toast.success("Catalog product updated successfully");
      } else {
        await adminApi.createCatalogProduct(payload);
        toast.success("Catalog product created successfully");
      }
      setIsModalOpen(false);
      fetchCatalog(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save product");
    } finally {
      setIsSaving(false);
    }
  };

  // Add Bulk Row
  const addBulkRow = () => {
    setBulkRows(prev => [
      ...prev,
      makeBulkRow()
    ]);
  };

  // Remove Bulk Row
  const removeBulkRow = (rowId) => {
    if (bulkRows.length === 1) {
      toast.error("At least one product is required.");
      return;
    }
    setBulkRows(prev => prev.filter(r => r.id !== rowId));
  };

  // Update Bulk Row fields
  const updateBulkRowField = (rowId, field, value) => {
    setBulkRows(prev => prev.map(row => {
      if (row.id === rowId) {
        return { ...row, [field]: value };
      }
      return row;
    }));
  };

  const updateBulkLegalField = (rowId, field, value) => {
    setBulkRows(prev => prev.map(row => row.id === rowId
      ? { ...row, legal: { ...row.legal, [field]: value } }
      : row));
  };

  // Upload main image for specific bulk row
  const handleBulkMainUpload = async (e, rowId) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBulkRows(prev => prev.map(r => r.id === rowId ? { ...r, isUploadingMain: true } : r));
    try {
      const url = await uploadImageFile(file);
      setBulkRows(prev => prev.map(r => r.id === rowId ? { ...r, mainImage: url, isUploadingMain: false } : r));
      toast.success("Row main image uploaded");
    } catch (error) {
      toast.error("Failed to upload row image");
      setBulkRows(prev => prev.map(r => r.id === rowId ? { ...r, isUploadingMain: false } : r));
    }
  };

  // Save Bulk Products
  const handleSaveBulk = async () => {
    // Validate all rows
    for (let i = 0; i < bulkRows.length; i++) {
      const r = bulkRows[i];
      if (!r.name.trim() || !r.description.trim() || !r.mainImage || !r.headerId || !r.categoryId || !r.subcategoryId) {
        toast.error(`Please complete all required fields and main image for product row #${i + 1}`);
        return;
      }
    }

    setIsSaving(true);
    try {
      const products = bulkRows.map(r => {
        const applyCommission = !!r.applyCommission;
        const commissionValue = applyCommission
          ? Math.max(0, Number(r.adminCommission) || 0)
          : 0;
        return {
          name: r.name.trim(),
          description: r.description.trim(),
          brand: r.brand.trim(),
          productDisclaimer: (r.productDisclaimer || "").trim(),
          weight: formatWeightField(r.weightValue, r.weightUnit),
          unit: r.unit,
          netQuantity: Number(r.netQuantity),
          barcode: r.barcode.trim(),
          foodType: r.foodType,
          searchSynonyms: r.searchSynonyms.split(",").map(v => v.trim()).filter(Boolean),
          alternativeNames: r.searchSynonyms.split(",").map(v => v.trim()).filter(Boolean),
          localizedNames: r.localizedNames.split(",").map(value => {
            const [languageCode, ...name] = value.split(":");
            return { languageCode: languageCode.trim(), name: name.join(":").trim() };
          }).filter(value => value.languageCode && value.name),
          hsnCode: r.hsnCode.trim(),
          gstStatus: r.gstStatus,
          gstSlabOverride: r.gstSlabOverride === "" ? null : Number(r.gstSlabOverride),
          isTaxInclusive: false,
          legal: { ...r.legal, allergens: r.legal.allergens.split(",").map(v => v.trim()).filter(Boolean) },
          tags: r.tags.split(",").map(t => t.trim()).filter(Boolean),
          mainImage: r.mainImage,
          galleryImages: r.galleryImages,
          headerId: r.headerId,
          categoryId: r.categoryId,
          subcategoryId: r.subcategoryId,
          applyCommission,
          adminCommission: commissionValue,
          adminCommissionValue: commissionValue,
          adminCommissionType: "percentage",
          status: "active"
        };
      });

      await adminApi.createCatalogProductsBulk({ products });
      toast.success(`${products.length} products added to catalog successfully!`);
      setIsModalOpen(false);
      fetchCatalog(1);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to bulk create products.");
    } finally {
      setIsSaving(false);
    }
  };

  // Open creation/edit modal
  const openModal = (item = null) => {
    if (item) {
      const applyCommission =
        item.applyCommission === true ||
        (item.applyCommission !== false && Number(item.adminCommission || item.adminCommissionValue || 0) > 0);
      const parsedWeight = parseWeightField(item.weight);
      setFormData({
        name: item.name || "",
        description: item.description || "",
        brand: item.brand || "",
        productDisclaimer: item.productDisclaimer || "",
        weightValue: parsedWeight.weightValue,
        weightUnit: parsedWeight.weightUnit,
        tags: Array.isArray(item.tags) ? item.tags.join(", ") : "",
        alternativeNames: Array.isArray(item.alternativeNames) ? item.alternativeNames.join(", ") : "",
        variantOptions: Array.isArray(item.variants) ? item.variants.map(v => v.name).filter(Boolean).join(", ") : "",
        headerId: item.headerId?._id || item.headerId || "",
        categoryId: item.categoryId?._id || item.categoryId || "",
        subcategoryId: item.subcategoryId?._id || item.subcategoryId || "",
        mainImage: item.mainImage || "",
        galleryImages: item.galleryImages || [],
        applyCommission,
        adminCommission: item.adminCommissionValue ?? item.adminCommission ?? "",
        syncToSellers: false,
      });
      setEditingItem(item);
      setActiveTab("single"); // Editing is single only
    } else {
      setFormData({
        name: "",
        description: "",
        brand: "",
        productDisclaimer: "",
        weightValue: "",
        weightUnit: "kg",
        tags: "",
        alternativeNames: "",
        variantOptions: "",
        headerId: "",
        categoryId: "",
        subcategoryId: "",
        mainImage: "",
        galleryImages: [],
        applyCommission: false,
        adminCommission: "",
        syncToSellers: false,
      });
      setBulkRows([makeBulkRow()]);
      setEditingItem(null);
      setActiveTab("single");
    }
    setModalTab("general");
    setIsModalOpen(true);
  };

  const confirmDelete = async () => {
    try {
      await adminApi.deleteCatalogProduct(itemToDelete._id || itemToDelete.id);
      toast.success("Catalog product deleted successfully");
      setIsDeleteModalOpen(false);
      fetchCatalog(page);
    } catch (error) {
      toast.error("Failed to delete catalog product");
    }
  };

  // Helper for generating dynamic subcategory selections based on headers & categories
  const currentCategoriesList = useMemo(() => {
    if (!formData.headerId) return [];
    const matchedHeader = categories.find(c => c._id === formData.headerId);
    return matchedHeader?.children || [];
  }, [formData.headerId, categories]);

  const currentSubcategoriesList = useMemo(() => {
    if (!formData.categoryId) return [];
    const matchedCat = currentCategoriesList.find(c => c._id === formData.categoryId);
    return matchedCat?.children || [];
  }, [formData.categoryId, currentCategoriesList]);

  const saveUnifiedCatalogProduct = async (state, intent) => {
    setIsSaving(true);
    try {
      const mainImage = state.mainImageFile ? await uploadImageFile(state.mainImageFile) : state.mainImage;
      const uploadedGallery = await Promise.all(state.galleryFiles.map(uploadImageFile));
      const payload = productPayload({
        ...state,
        mainImage,
        galleryImages: [...state.galleryImages, ...uploadedGallery],
        mainImageFile: null,
        galleryFiles: [],
      }, { catalog: true, intent });
      delete payload.mainImageFile;
      delete payload.galleryFiles;
      if (editingItem) await adminApi.updateCatalogProduct(editingItem._id || editingItem.id, payload);
      else await adminApi.createCatalogProduct(payload);
      toast.success(editingItem ? "Catalog product updated" : "Catalog product created");
      setIsModalOpen(false);
      fetchCatalog(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save catalog product");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 pb-10">
      <PageHeader
        className="!mb-0"
        title="Master Product Catalog"
        description="Create standard catalog items that sellers can pick, price, and sell."
        badge={
          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
            Centralized
          </span>
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsBulkUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Bulk Excel Upload
            </button>
            <button
              type="button"
              onClick={() => openModal(null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Catalog Item
            </button>
          </div>
        }
      />

      {/* Catalog Directory Panel */}
      <DashCard
        title="Catalog Directory"
        subtitle={`${total} ${total === 1 ? "item" : "items"} total`}
        headerAction={
          selectedIds.length > 0 ? (
            <button
              type="button"
              onClick={() => setIsBulkModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Tag className="h-3.5 w-3.5" />
              Edit Rates ({selectedIds.length})
            </button>
          ) : null
        }
        contentClassName="p-0"
      >
        {/* Compact Filter Toolbar */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2 border-b border-slate-100 px-3 py-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search catalog items by ID, name, brand or tag..."
              className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs font-medium text-slate-700 placeholder:text-slate-400 outline-none hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="w-full lg:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 outline-none cursor-pointer hover:border-slate-300 focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">All Categories</option>
            {categories.map((h) => (
              <optgroup key={h._id || h.id} label={h.name}>
                <option value={h._id || h.id}>All {h.name}</option>
                {(h.children || []).map((c) => (
                  <option key={c._id || c.id} value={c._id || c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {/* Table Data */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/60 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="pl-3 pr-0 py-2 w-9 text-left">
                  <input
                    type="checkbox"
                    className="rounded border-slate-300 text-primary focus:ring-primary"
                    aria-label="Select all catalog items on this page"
                    checked={catalogItems.length > 0 && catalogItems.every((i) => selectedIds.includes(i._id || i.id))}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="px-3 py-2 text-left w-[38%]">Product Details</th>
                <th className="px-3 py-2 text-left">Brand</th>
                <th className="px-3 py-2 text-left">Commission</th>
                <th className="px-3 py-2 text-left">Header</th>
                <th className="px-3 py-2 text-left">Category</th>
                <th className="px-3 py-2 text-left">Subcategory</th>
                <th className="px-3 py-2 text-right w-[10%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan="8" className="px-4 py-14 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="h-5 w-5 text-primary animate-spin" />
                      <p className="text-xs font-medium text-slate-500">Loading catalog...</p>
                    </div>
                  </td>
                </tr>
              ) : catalogItems.length === 0 ? (
                <tr>
                  <td colSpan="8" className="px-4 py-14 text-center text-xs font-medium text-slate-400">
                    No catalog items found. Create one to get started.
                  </td>
                </tr>
              ) : (
                catalogItems.map((item) => (
                  <tr key={item._id || item.id} className="hover:bg-slate-50/70 transition-colors group">
                    <td className="pl-3 pr-0 py-2.5 align-middle">
                      <input
                        type="checkbox"
                        className="rounded border-slate-300 text-primary focus:ring-primary"
                        aria-label={`Select ${item.name}`}
                        checked={selectedIds.includes(item._id || item.id)}
                        onChange={() => toggleSelected(item._id || item.id)}
                      />
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                          <img
                            src={getProductImageUrl(item.mainImage)}
                            alt={item.name}
                            onError={handleProductImageError}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {item.code && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                {item.code}
                              </span>
                            )}
                            <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate max-w-sm">{item.description}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {item.brand || "N/A"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      {(() => {
                        const applied =
                          item.applyCommission === true ||
                          (item.applyCommission !== false &&
                            Number(item.adminCommission || item.adminCommissionValue || 0) > 0);
                        const value = item.adminCommissionValue ?? item.adminCommission ?? 0;
                        return (
                          <EditableCell
                            initialValue={applied ? value : ""}
                            suffix="%"
                            max="100"
                            onSave={(v) => saveCatalogCommission(item, v)}
                            display={
                              applied ? (
                                <span className="inline-block rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
                                  {value}%
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400" title="Uses the category commission. Click to set one for this item.">
                                  Category
                                </span>
                              )
                            }
                          />
                        );
                      })()}
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <span className="inline-block rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                        {item.headerId?.name || "N/A"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <span className="text-xs font-medium text-slate-800">
                        {item.categoryId?.name || "N/A"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <span className="text-xs text-slate-500">
                        {item.subcategoryId?.name || "N/A"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right align-middle">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-primary/40 hover:text-primary transition-colors"
                          title="Edit catalog item"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setItemToDelete(item); setIsDeleteModalOpen(true); }}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                          title="Delete catalog item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-3 py-2 border-t border-slate-100">
          <Pagination
            page={page}
            totalPages={Math.ceil(total / pageSize) || 1}
            total={total}
            pageSize={pageSize}
            onPageChange={(p) => fetchCatalog(p)}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setPage(1);
            }}
            loading={isLoading}
          />
        </div>
      </DashCard>

      <BulkRatesModal
        open={isBulkModalOpen}
        count={selectedIds.length}
        noun="catalog item"
        showHandling={false}
        packing={false}
        gst={false}
        onClose={() => setIsBulkModalOpen(false)}
        onSubmit={handleBulkRatesSubmit}
      />

      <CatalogBulkUploadModal
        open={isBulkUploadOpen}
        onClose={() => setIsBulkUploadOpen(false)}
        onSuccess={() => fetchCatalog(1)}
      />

      {/* Main Creation/Edit Modal */}
      {isModalOpen && activeTab === "single" && <div className="fixed inset-0 z-[1100] overflow-y-auto bg-slate-950/50 p-3 backdrop-blur-sm md:p-8"><div className="mx-auto max-w-6xl"><UnifiedProductForm title={editingItem ? "Edit catalogue product" : "Add catalogue product"} initialData={editingItem || undefined} categories={categories} products={catalogItems} catalog admin saving={isSaving} onCancel={() => setIsModalOpen(false)} onSave={saveUnifiedCatalogProduct} /></div></div>}
      <AnimatePresence>
        {isModalOpen && activeTab === "bulk" && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 lg:p-12 overflow-hidden overscroll-contain">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-5xl relative z-10 bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
              data-lenis-prevent
              data-lenis-prevent-touch
              data-lenis-prevent-wheel
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between p-5 border-b border-slate-100">
                <div className="flex items-center space-x-3">
                  <div className="h-10 w-10 bg-slate-900 text-white rounded-xl flex items-center justify-center">
                    <HiOutlineCube className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">
                      {editingItem ? "Edit Catalog Item" : "Create Master Catalog Product"}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Define canonical catalog attributes.
                    </p>
                  </div>
                </div>
                <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400">
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              {/* Edit Mode Tab Toggles (Only show on Create) */}
              {!editingItem && (
                <div className="flex border-b border-slate-100 bg-slate-50/50 px-5">
                  <button
                    onClick={() => setActiveTab("single")}
                    className={cn(
                      "px-4 py-3 text-xs font-bold border-b-2 transition-all",
                      activeTab === "single" ? "border-black text-black" : "border-transparent text-slate-500 hover:text-slate-950"
                    )}
                  >
                    Single Product
                  </button>
                  <button
                    onClick={() => setActiveTab("bulk")}
                    className={cn(
                      "px-4 py-3 text-xs font-bold border-b-2 transition-all",
                      activeTab === "bulk" ? "border-black text-black" : "border-transparent text-slate-500 hover:text-slate-950"
                    )}
                  >
                    Bulk Add Products
                  </button>
                </div>
              )}

              {/* Form Content Area */}
              <div 
                className="flex-1 overflow-y-auto p-6 custom-scrollbar-light max-h-[70vh]"
                data-lenis-prevent
                data-lenis-prevent-touch
                data-lenis-prevent-wheel
              >
                {activeTab === "single" ? (
                  <div className="space-y-6">
                    {/* Single Tab Layout */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Product Title *</label>
                        <input
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                          placeholder="e.g. iPhone 15 Pro Max"
                        />
                      </div>
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Brand Name</label>
                        <input
                          value={formData.brand}
                          onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                          placeholder="e.g. Apple"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 flex flex-col">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Description *</label>
                      <textarea
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-100 border-none rounded-xl text-sm font-semibold min-h-[100px] outline-none focus:ring-2 focus:ring-black/5"
                        placeholder="Describe the product details..."
                      />
                    </div>

                    <div className="space-y-2 flex flex-col">
                      <div className="flex items-baseline justify-between">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Product Disclaimer (optional)</label>
                        <span className="text-[10px] font-bold text-slate-400">{formData.productDisclaimer.length}/{PRODUCT_DISCLAIMER_MAX}</span>
                      </div>
                      <textarea
                        value={formData.productDisclaimer}
                        maxLength={PRODUCT_DISCLAIMER_MAX}
                        onChange={(e) => setFormData({ ...formData, productDisclaimer: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-100 border-none rounded-xl text-sm font-semibold min-h-[80px] outline-none focus:ring-2 focus:ring-black/5"
                        placeholder="Shown to customers at the end of checkout when this product is in their cart."
                      />
                    </div>

                    {/* Categories dropdowns */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Header Category *</label>
                        <select
                          value={formData.headerId}
                          onChange={(e) => setFormData({ ...formData, headerId: e.target.value, categoryId: "", subcategoryId: "" })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none cursor-pointer"
                        >
                          <option value="">Select Header</option>
                          {categories.map(c => (
                            <option key={c._id} value={c._id}>{c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Main Category *</label>
                        <select
                          value={formData.categoryId}
                          disabled={!formData.headerId}
                          onChange={(e) => setFormData({ ...formData, categoryId: e.target.value, subcategoryId: "" })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none cursor-pointer disabled:opacity-50"
                        >
                          <option value="">Select Category</option>
                          {currentCategoriesList.map(c => (
                            <option key={c._id} value={c._id}>{c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Sub-Category *</label>
                        <select
                          value={formData.subcategoryId}
                          disabled={!formData.categoryId}
                          onChange={(e) => setFormData({ ...formData, subcategoryId: e.target.value })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none cursor-pointer disabled:opacity-50"
                        >
                          <option value="">Select Subcategory</option>
                          {currentSubcategoriesList.map(c => (
                            <option key={c._id} value={c._id}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Weight</label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={formData.weightValue}
                            onChange={(e) => setFormData({ ...formData, weightValue: e.target.value })}
                            className="w-full min-w-0 px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                            placeholder="e.g. 1"
                          />
                          <select
                            value={formData.weightUnit}
                            onChange={(e) => setFormData({ ...formData, weightUnit: e.target.value })}
                            className="w-28 shrink-0 px-3 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none cursor-pointer"
                          >
                            {WEIGHT_UNITS.map((unit) => (
                              <option key={unit} value={unit}>{unit}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Tags (comma-separated)</label>
                        <input
                          value={formData.tags}
                          onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                          placeholder="e.g. mobile, electronics, apple"
                        />
                      </div>
                      <div className="space-y-2 flex flex-col">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Alternative Names (comma-separated)</label>
                        <input
                          value={formData.alternativeNames}
                          onChange={(e) => setFormData({ ...formData, alternativeNames: e.target.value })}
                          className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                          placeholder="e.g. Apple, Fresh Apple, Washington Apple"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 flex flex-col">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Variant Options (comma-separated)</label>
                      <input
                        value={formData.variantOptions}
                        onChange={(e) => setFormData({ ...formData, variantOptions: e.target.value })}
                        className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5"
                        placeholder="e.g. 500g, 1kg, 2kg, 5kg"
                      />
                      <p className="text-[10px] text-slate-400 font-medium">
                        Suggested variant names for sellers to pick from when they claim this item — price and stock are set by the seller per variant.
                      </p>
                    </div>

                    {/* Commission */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!formData.applyCommission}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              applyCommission: e.target.checked,
                              adminCommission: e.target.checked ? formData.adminCommission : "",
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-black focus:ring-black"
                        />
                        Apply product commission
                      </label>
                      <p className="text-xs text-slate-500">
                        When enabled, this product commission overrides category commission at checkout.
                      </p>
                      <div className="max-w-xs space-y-2">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                          Admin Commission (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={formData.adminCommission}
                          disabled={!formData.applyCommission}
                          onChange={(e) =>
                            setFormData({ ...formData, adminCommission: e.target.value })
                          }
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-black/5 disabled:opacity-50"
                          placeholder="e.g. 10"
                        />
                      </div>
                    </div>

                    {/* Image uploads */}
                    <div className="space-y-4">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Product Images</label>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {/* Main Image Upload Box */}
                        <div className="border-2 border-dashed border-slate-200 rounded-xl p-4 flex flex-col items-center justify-center min-h-[140px] relative overflow-hidden bg-slate-50 hover:bg-slate-100/50 transition-colors">
                          {formData.mainImage ? (
                            <>
                              <img src={formData.mainImage} alt="Main" onError={handleProductImageError} className="absolute inset-0 w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ ...prev, mainImage: "" }))}
                                className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1.5 hover:bg-red-600 transition-colors"
                              >
                                <HiOutlineXMark className="h-4 w-4" />
                              </button>
                            </>
                          ) : (
                            <label className="cursor-pointer flex flex-col items-center justify-center w-full h-full">
                              <HiOutlinePhoto className="h-8 w-8 text-slate-400 mb-1" />
                              <span className="text-[11px] font-bold text-slate-500">Upload Main Image *</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleSingleImageUpload(e, "main")}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>

                        {/* Gallery Images Boxes */}
                        {formData.galleryImages.map((img, idx) => (
                          <div key={idx} className="border border-slate-200 rounded-xl min-h-[140px] relative overflow-hidden">
                            <img src={img} alt="Gallery" onError={handleProductImageError} className="absolute inset-0 w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setFormData(prev => ({ ...prev, galleryImages: prev.galleryImages.filter((_, i) => i !== idx) }))}
                              className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1.5 hover:bg-red-600 transition-colors"
                            >
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          </div>
                        ))}

                        {formData.galleryImages.length < 5 && (
                          <div className="border-2 border-dashed border-slate-200 rounded-xl p-4 flex flex-col items-center justify-center min-h-[140px] bg-slate-50 hover:bg-slate-100/50 transition-colors">
                            <label className="cursor-pointer flex flex-col items-center justify-center w-full h-full">
                              <HiOutlinePlus className="h-7 w-7 text-slate-400 mb-1" />
                              <span className="text-[10px] font-bold text-slate-500">Add Gallery Image</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleSingleImageUpload(e, "gallery")}
                                className="hidden"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Sync to Sellers Checkbox (Only on Edit) */}
                    {editingItem && (
                      <div className="flex items-center space-x-3 bg-brand-50 p-4 rounded-xl border border-brand-100">
                        <input
                          id="syncToSellers"
                          type="checkbox"
                          checked={formData.syncToSellers}
                          onChange={(e) => setFormData(prev => ({ ...prev, syncToSellers: e.target.checked }))}
                          className="h-4 w-4 rounded border-brand-300 text-black focus:ring-black"
                        />
                        <label htmlFor="syncToSellers" className="text-xs font-bold text-brand-700 cursor-pointer">
                          Sync catalog/display updates (name, images, category, product disclaimer, etc.) to all active seller product listings linked to this catalog item.
                          <span className="block font-normal text-brand-500 mt-1">Commission changes always sync automatically, regardless of this checkbox.</span>
                        </label>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Bulk Tab Layout */}
                    <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-xs font-bold text-amber-700 flex items-center gap-2">
                      <HiOutlineSparkles className="h-5 w-5 shrink-0" />
                      <span>Admins can add multiple products at once. Images are uploaded instantly upon selection.</span>
                    </div>

                    <div className="space-y-4">
                      {bulkRows.map((row, index) => {
                        const rowCategories = categories.find(c => c._id === row.headerId)?.children || [];
                        const rowSubcategories = rowCategories.find(c => c._id === row.categoryId)?.children || [];

                        return (
                          <div key={row.id} className="border border-slate-200 rounded-xl p-5 bg-slate-50/30 space-y-4 relative">
                            {/* Remove Row Button */}
                            <button
                              type="button"
                              onClick={() => removeBulkRow(row.id)}
                              className="absolute top-4 right-4 text-slate-400 hover:text-red-500 p-1 hover:bg-slate-100 rounded-full transition-colors"
                              title="Delete Row"
                            >
                              <HiOutlineTrash className="h-5 w-5" />
                            </button>

                            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-widest">
                              Product Row #{index + 1}
                            </h4>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Product Name *</label>
                                <input
                                  value={row.name}
                                  onChange={(e) => updateBulkRowField(row.id, "name", e.target.value)}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                                  placeholder="Product Name"
                                />
                              </div>

                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Brand</label>
                                <input
                                  value={row.brand}
                                  onChange={(e) => updateBulkRowField(row.id, "brand", e.target.value)}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                                  placeholder="Brand Name"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col space-y-1.5">
                              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Description *</label>
                              <textarea
                                value={row.description}
                                onChange={(e) => updateBulkRowField(row.id, "description", e.target.value)}
                                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold min-h-[60px] max-h-[120px] outline-none resize-y"
                                placeholder="Write description..."
                              />
                            </div>

                            <div className="flex flex-col space-y-1.5">
                              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Product Disclaimer (optional)</label>
                              <textarea
                                value={row.productDisclaimer || ""}
                                maxLength={PRODUCT_DISCLAIMER_MAX}
                                onChange={(e) => updateBulkRowField(row.id, "productDisclaimer", e.target.value)}
                                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold min-h-[48px] max-h-[100px] outline-none resize-y"
                                placeholder="Shown at the end of checkout when this product is in the cart"
                              />
                            </div>

                            {/* Category pickers for row */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Header Category *</label>
                                <select
                                  value={row.headerId}
                                  onChange={(e) => {
                                    setBulkRows(prev => prev.map(item => item.id === row.id ? { ...item, headerId: e.target.value, categoryId: "", subcategoryId: "" } : item));
                                  }}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none cursor-pointer"
                                >
                                  <option value="">Select Header</option>
                                  {categories.map(c => (
                                    <option key={c._id} value={c._id}>{c.name}</option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Main Category *</label>
                                <select
                                  value={row.categoryId}
                                  disabled={!row.headerId}
                                  onChange={(e) => {
                                    setBulkRows(prev => prev.map(item => item.id === row.id ? { ...item, categoryId: e.target.value, subcategoryId: "" } : item));
                                  }}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-50"
                                >
                                  <option value="">Select Category</option>
                                  {rowCategories.map(c => (
                                    <option key={c._id} value={c._id}>{c.name}</option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Sub-Category *</label>
                                <select
                                  value={row.subcategoryId}
                                  disabled={!row.categoryId}
                                  onChange={(e) => updateBulkRowField(row.id, "subcategoryId", e.target.value)}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-50"
                                >
                                  <option value="">Select Subcategory</option>
                                  {rowSubcategories.map(c => (
                                    <option key={c._id} value={c._id}>{c.name}</option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Weight</label>
                                <div className="flex gap-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={row.weightValue}
                                    onChange={(e) => updateBulkRowField(row.id, "weightValue", e.target.value)}
                                    className="w-full min-w-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                                    placeholder="e.g. 500"
                                  />
                                  <select
                                    value={row.weightUnit || "kg"}
                                    onChange={(e) => updateBulkRowField(row.id, "weightUnit", e.target.value)}
                                    className="w-24 shrink-0 px-2 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none cursor-pointer"
                                  >
                                    {WEIGHT_UNITS.map((unit) => (
                                      <option key={unit} value={unit}>{unit}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div className="flex flex-col space-y-1.5">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tags (comma-separated)</label>
                                <input
                                  value={row.tags}
                                  onChange={(e) => updateBulkRowField(row.id, "tags", e.target.value)}
                                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                                  placeholder="e.g. organic, nuts"
                                />
                              </div>
                            </div>

                            <details className="rounded-lg border border-slate-200 bg-white p-3" open>
                              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-600">Legal, search and tax fields</summary>
                              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                                <label className="text-[10px] font-bold uppercase text-slate-400">Food type<select value={row.foodType} onChange={(e) => updateBulkRowField(row.id, "foodType", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700"><option value="">Select…</option><option value="veg">Veg</option><option value="non_veg">Non-veg</option><option value="egg">Egg</option><option value="non_food">Non-food</option></select></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">Unit<select value={row.unit} onChange={(e) => updateBulkRowField(row.id, "unit", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700"><option value="">Select…</option>{["kg","g","l","ml","piece","pack","packet","other"].map(unit => <option key={unit}>{unit}</option>)}</select></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">Net quantity<input type="number" value={row.netQuantity} onChange={(e) => updateBulkRowField(row.id, "netQuantity", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">Barcode / GTIN<input value={row.barcode} onChange={(e) => updateBulkRowField(row.id, "barcode", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">HSN code<input value={row.hsnCode} onChange={(e) => updateBulkRowField(row.id, "hsnCode", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">GST status<select value={row.gstStatus} onChange={(e) => updateBulkRowField(row.id, "gstStatus", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700"><option value="taxable">Taxable</option><option value="exempt">Exempt</option><option value="nil_rated">Nil-rated</option><option value="non_gst">Non-GST</option></select></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">GST rate<input type="number" min="0" max="100" step="any" placeholder="Inherit" value={row.gstSlabOverride} onChange={(e) => updateBulkRowField(row.id, "gstSlabOverride", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400 md:col-span-2">Search synonyms<input value={row.searchSynonyms} onChange={(e) => updateBulkRowField(row.id, "searchSynonyms", e.target.value)} placeholder="Comma separated" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400 md:col-span-3">Localized names<input value={row.localizedNames} onChange={(e) => updateBulkRowField(row.id, "localizedNames", e.target.value)} placeholder="hi:नाम, or:ନାମ" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                {[['fssaiLicenseNumber','FSSAI licence'],['batchNumber','Batch number'],['countryOfOrigin','Country of origin'],['manufacturerPacker','Manufacturer / packer'],['storageInstructions','Storage instructions']].map(([field,label]) => <label key={field} className="text-[10px] font-bold uppercase text-slate-400">{label}<input value={row.legal[field]} onChange={(e) => updateBulkLegalField(row.id, field, e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>)}
                                {[['fssaiLicenseExpiry','FSSAI expiry'],['manufactureDate','Manufacture date'],['expiryDate','Best before / expiry']].map(([field,label]) => <label key={field} className="text-[10px] font-bold uppercase text-slate-400">{label}<input type="date" value={row.legal[field]} onChange={(e) => updateBulkLegalField(row.id, field, e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>)}
                                <label className="text-[10px] font-bold uppercase text-slate-400 md:col-span-2">Ingredients<textarea value={row.legal.ingredients} onChange={(e) => updateBulkLegalField(row.id, "ingredients", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                                <label className="text-[10px] font-bold uppercase text-slate-400">Allergens<input value={row.legal.allergens} onChange={(e) => updateBulkLegalField(row.id, "allergens", e.target.value)} placeholder="milk, nuts" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-700" /></label>
                              </div>
                            </details>

                            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!row.applyCommission}
                                  onChange={(e) => {
                                    setBulkRows((prev) =>
                                      prev.map((item) =>
                                        item.id === row.id
                                          ? {
                                              ...item,
                                              applyCommission: e.target.checked,
                                              adminCommission: e.target.checked
                                                ? item.adminCommission
                                                : "",
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-black focus:ring-black"
                                />
                                Apply product commission
                              </label>
                              <div className="max-w-xs">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                  Admin Commission (%)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={row.adminCommission}
                                  disabled={!row.applyCommission}
                                  onChange={(e) =>
                                    updateBulkRowField(row.id, "adminCommission", e.target.value)
                                  }
                                  className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none disabled:opacity-50"
                                  placeholder="e.g. 10"
                                />
                              </div>
                            </div>

                            {/* Row Image upload */}
                            <div className="flex items-center gap-4">
                              <div className="h-14 w-14 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden relative flex items-center justify-center shrink-0">
                                {row.mainImage ? (
                                  <img src={row.mainImage} alt="Preview" onError={handleProductImageError} className="h-full w-full object-cover" />
                                ) : (
                                  <HiOutlinePhoto className="h-6 w-6 text-slate-400" />
                                )}
                              </div>
                              <div className="flex flex-col space-y-1">
                                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Product Main Image *</label>
                                <label className="cursor-pointer bg-white border border-slate-200 hover:bg-slate-50 transition-colors px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 flex items-center gap-1.5 w-fit">
                                  {row.isUploadingMain ? (
                                    <>
                                      <HiOutlineArrowPath className="h-4 w-4 animate-spin" />
                                      <span>Uploading...</span>
                                    </>
                                  ) : (
                                    <>
                                      <HiOutlinePhoto className="h-4 w-4" />
                                      <span>Choose Main Image</span>
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    disabled={row.isUploadingMain}
                                    onChange={(e) => handleBulkMainUpload(e, row.id)}
                                    className="hidden"
                                  />
                                </label>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={addBulkRow}
                      className="flex items-center justify-center gap-1.5 w-full py-3 border-2 border-dashed border-slate-200 text-slate-500 hover:text-black hover:border-black rounded-xl transition-all text-xs font-bold bg-white"
                    >
                      <HiOutlinePlus className="h-4 w-4" />
                      <span>Add Product Row</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end p-5 border-t border-slate-100 bg-slate-50/50 space-x-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={activeTab === "single" ? handleSaveSingle : handleSaveBulk}
                  disabled={isSaving}
                  className="px-5 py-2 bg-black hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  {isSaving && <HiOutlineArrowPath className="h-4 w-4 animate-spin" />}
                  <span>{editingItem ? "Save Changes" : "Save to Catalog"}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        title="Delete Catalog Item"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-500">
            Are you sure you want to delete this catalog item? This will remove the item from the master catalog, and unlink any sellers actively listing this product.
          </p>
          <div className="flex justify-end space-x-3">
            <button
              onClick={() => setIsDeleteModalOpen(false)}
              className="px-4 py-2 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              onClick={confirmDelete}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold"
            >
              Delete
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default CatalogManagement;
