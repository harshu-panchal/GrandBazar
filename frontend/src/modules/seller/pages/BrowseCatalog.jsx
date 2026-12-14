import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axiosInstance from "@core/api/axios";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import { sellerApi } from "../services/sellerApi";
import StoreCatalogImportPanel from "../components/StoreCatalogImportPanel";
import { toast } from "sonner";
import {
  HiOutlineMagnifyingGlass,
  HiOutlineChevronRight,
  HiOutlineTag,
  HiOutlineXMark,
  HiOutlineInboxStack,
  HiOutlineCurrencyDollar,
  HiOutlineArchiveBox,
  HiOutlineArrowPath,
  HiOutlineSquaresPlus,
  HiOutlinePlus,
  HiOutlineTrash,
  HiOutlinePhoto,
  HiOutlineSparkles,
  HiOutlineListBullet,
  HiOutlineSquares2X2,
  HiOutlineEye,
} from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";

// A product with variants still needs top-level price/salePrice/stock (listing
// cards, sorting and the commission preview read them). Derive them from the
// variants: the cheapest variant's price, and the total stock across variants.
const deriveFromVariants = (variants = []) => {
  const effective = (v) => {
    const mrp = Number(v.price) || 0;
    const sale = Number(v.salePrice) || 0;
    return sale > 0 && sale < mrp ? sale : mrp;
  };
  const priced = variants.filter((v) => Number(v.price) > 0);
  if (priced.length === 0) return { price: 0, salePrice: 0, stock: 0 };
  const cheapest = priced.reduce((best, v) => (effective(v) < effective(best) ? v : best));
  return {
    price: Number(cheapest.price),
    salePrice: Number(cheapest.salePrice) || 0,
    stock: priced.reduce((sum, v) => sum + (Number(v.stock) || 0), 0),
  };
};

const DetailField = ({ label, value }) => (
  <div className="bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-100">
    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</p>
    <p className="text-slate-700 font-semibold mt-0.5 capitalize">{value}</p>
  </div>
);

const BrowseCatalog = () => {
  const navigate = useNavigate();
  const [catalogItems, setCatalogItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [sellerProducts, setSellerProducts] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [isLoading, setIsLoading] = useState(true);
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [viewItem, setViewItem] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedItems, setSelectedItems] = useState([]);
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [isBulkReviewOpen, setIsBulkReviewOpen] = useState(false);
  const [bulkReviewItems, setBulkReviewItems] = useState([]);
  const [commissionInfo, setCommissionInfo] = useState(null);
  const [isListView, setIsListView] = useState(false);

  // Claim Form Inputs
  const [claimData, setClaimData] = useState({
    name: "",
    price: "",
    salePrice: "",
    stock: "",
    sku: "",
    variants: [],
    imagesList: [],
    isSignatureProduct: false,
    addons: [],
  });

  const fetchCategories = async () => {
    try {
      const [catsRes, prodsRes] = await Promise.all([
        sellerApi.getCategoryTree(),
        sellerApi.getProducts({ limit: 100 })
      ]);
      if (catsRes.data.success) {
        setCategories(catsRes.data.results || catsRes.data.result || []);
      }
      if (prodsRes.data.success) {
        setSellerProducts(prodsRes.data.result?.items || prodsRes.data.results?.items || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchCatalog = async () => {
    setIsLoading(true);
    try {
      const params = { page: 1, limit: 40, status: "active" };
      if (searchTerm) params.search = searchTerm;
      if (filterCategory !== "all") {
        const isHeader = categories.some(h => (h._id || h.id) === filterCategory);
        if (isHeader) {
          params.headerId = filterCategory;
        } else {
          params.categoryId = filterCategory;
        }
      }

      const response = await sellerApi.getCatalogProducts(params);
      if (response.data.success) {
        setCatalogItems(response.data.result?.items || []);
      }
    } catch (error) {
      toast.error("Failed to load catalog products");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCatalog();
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm, filterCategory]);

  useEffect(() => {
    if (isClaimModalOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isClaimModalOpen]);

  useEffect(() => {
    const categoryId = selectedProduct?.categoryId?._id || selectedProduct?.categoryId;
    const price =
      claimData.variants.length > 0
        ? deriveFromVariants(claimData.variants).price
        : Number(claimData.price);
    if (!isClaimModalOpen || !categoryId || !Number.isFinite(price) || price <= 0) {
      setCommissionInfo(null);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const response = await sellerApi.previewCommission({
          price,
          categoryId: String(categoryId),
          quantity: 1,
        });
        setCommissionInfo(response.data.result);
      } catch {
        setCommissionInfo(null);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [isClaimModalOpen, selectedProduct, claimData.price, claimData.variants]);

  const catalogVariantsOf = (item) =>
    (Array.isArray(item?.variants) ? item.variants : []).filter((v) => String(v?.name || "").trim());

  const openBulkReview = () => {
    if (selectedItems.length === 0) return;
    const items = catalogItems
      .filter(item => selectedItems.includes(item._id || item.id))
      .map(item => ({
        canonical: item,
        catalogProductId: item._id || item.id,
        name: item.name,
        mainImage: item.mainImage,
        price: "",
        salePrice: "",
        stock: "10",
        // Variants the admin defined on the catalogue item: price the ones you
        // sell, leave the rest blank (they won't be added).
        variants: catalogVariantsOf(item).map((v, idx) => ({
          id: `${item._id || item.id}-${idx}`,
          name: String(v.name).trim(),
          price: "",
          salePrice: "",
          stock: "10",
        })),
      }));
    setBulkReviewItems(items);
    setIsBulkReviewOpen(true);
  };

  const updateBulkReviewItem = (catalogProductId, field, value) => {
    setBulkReviewItems(prev =>
      prev.map(item =>
        item.catalogProductId === catalogProductId ? { ...item, [field]: value } : item,
      ),
    );
  };

  const updateBulkVariant = (catalogProductId, variantId, field, value) => {
    setBulkReviewItems(prev =>
      prev.map(item =>
        item.catalogProductId === catalogProductId
          ? { ...item, variants: item.variants.map(v => (v.id === variantId ? { ...v, [field]: value } : v)) }
          : item,
      ),
    );
  };

  const addBulkVariant = (catalogProductId) => {
    setBulkReviewItems(prev =>
      prev.map(item =>
        item.catalogProductId === catalogProductId
          ? { ...item, variants: [...item.variants, { id: `${catalogProductId}-${Date.now()}`, name: "", price: "", salePrice: "", stock: "10" }] }
          : item,
      ),
    );
  };

  const removeBulkVariant = (catalogProductId, variantId) => {
    setBulkReviewItems(prev =>
      prev.map(item =>
        item.catalogProductId === catalogProductId
          ? { ...item, variants: item.variants.filter(v => v.id !== variantId) }
          : item,
      ),
    );
  };

  // Variants left without a price are not added; only priced rows are sent.
  const pricedBulkVariants = (item) => item.variants.filter(v => Number(v.price) > 0);

  const handleBulkClaim = async () => {
    if (bulkReviewItems.length === 0) return;

    for (const item of bulkReviewItems) {
      if (item.variants.length > 0) {
        const priced = pricedBulkVariants(item);
        if (priced.length === 0) {
          toast.error(`Set a price for at least one variant of "${item.name}", or remove its variants to use a single price.`);
          return;
        }
        if (priced.some(v => !v.name.trim())) {
          toast.error(`Give every priced variant of "${item.name}" a name.`);
          return;
        }
        if (priced.some(v => v.stock === "" || Number(v.stock) < 0)) {
          toast.error(`Please set a valid stock for the variants of "${item.name}".`);
          return;
        }
        const names = priced.map(v => v.name.trim().toLowerCase());
        if (new Set(names).size !== names.length) {
          toast.error(`Variant names of "${item.name}" must be different from each other.`);
          return;
        }
        const badSale = priced.find(v => Number(v.salePrice) > 0 && Number(v.salePrice) >= Number(v.price));
        if (badSale) {
          toast.error(`The discount price of "${badSale.name.trim()}" (${item.name}) must be lower than its price.`);
          return;
        }
      } else if (!item.price || Number(item.price) <= 0 || item.stock === "" || Number(item.stock) < 0) {
        toast.error(`Please set a valid price and stock for "${item.name}"`);
        return;
      } else if (Number(item.salePrice) > 0 && Number(item.salePrice) >= Number(item.price)) {
        toast.error(`The discount price of "${item.name}" must be lower than its price.`);
        return;
      }
    }

    setIsBulkSubmitting(true);
    try {
      const payload = {
        products: bulkReviewItems.map(item => {
          if (item.variants.length > 0) {
            const priced = pricedBulkVariants(item).map(v => ({
              name: v.name.trim(),
              price: Number(v.price),
              salePrice: Number(v.salePrice) || 0,
              stock: Number(v.stock),
            }));
            const base = deriveFromVariants(priced);
            return {
              catalogProductId: item.catalogProductId,
              price: base.price,
              salePrice: base.salePrice,
              stock: base.stock,
              name: item.name,
              mainImage: item.mainImage,
              variants: priced,
            };
          }
          return {
            catalogProductId: item.catalogProductId,
            price: Number(item.price),
            salePrice: Number(item.salePrice) || 0,
            stock: Number(item.stock),
            name: item.name,
            mainImage: item.mainImage,
          };
        }),
      };

      const res = await sellerApi.bulkClaimCatalogProducts(payload);
      if (res.data.success) {
        const failed = res.data.result?.errors || [];
        if (failed.length > 0) {
          toast.error(`${failed.map(f => `${f.name}: ${f.error}`).join("; ")}`);
        }
        toast.success(res.data.message || "Bulk clone successful!");
        setSelectedItems([]);
        setBulkReviewItems([]);
        setIsBulkReviewOpen(false);
        navigate("/seller/products");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to bulk clone products");
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const openClaimModal = (product) => {
    const initialImages = [];
    if (product.mainImage) {
      initialImages.push({
        url: product.mainImage,
        isCatalog: true,
        isSelected: true,
        isMain: true
      });
    }
    if (Array.isArray(product.galleryImages)) {
      product.galleryImages.forEach(img => {
        if (img && img !== product.mainImage) {
          initialImages.push({
            url: img,
            isCatalog: true,
            isSelected: true,
            isMain: false
          });
        }
      });
    }

    setSelectedProduct(product);
    setClaimData({
      name: product.name || "",
      price: "",
      salePrice: "",
      stock: "10",
      sku: "",
      // Start from the variants the admin defined on this catalogue item; the
      // seller only fills in price / stock for each (and may drop or add rows).
      variants: catalogVariantsOf(product).map((v, idx) => ({
        id: `${Date.now()}-${idx}`,
        name: String(v.name).trim(),
        weight: String(v.weight || "").trim(),
        price: "",
        salePrice: "",
        stock: "10",
        sku: "",
      })),
      imagesList: initialImages,
      isSignatureProduct: false,
      addons: []
    });
    setIsClaimModalOpen(true);
  };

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

  const handleSingleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    toast.loading("Uploading image...");
    try {
      const url = await uploadImageFile(file);
      setClaimData(prev => {
        const hasMain = prev.imagesList.some(img => img.isSelected && img.isMain);
        return {
          ...prev,
          imagesList: [
            ...prev.imagesList,
            {
              url,
              isCatalog: false,
              isSelected: true,
              isMain: !hasMain
            }
          ]
        };
      });
      toast.success("Custom image uploaded successfully");
    } catch (error) {
      toast.error("Failed to upload image");
    } finally {
      toast.dismiss();
    }
  };

  const toggleImageSelection = (index) => {
    setClaimData(prev => {
      const newList = prev.imagesList.map((img, idx) => {
        if (idx === index) {
          const isSelected = !img.isSelected;
          const isMain = isSelected ? img.isMain : false;
          return { ...img, isSelected, isMain };
        }
        return img;
      });

      // If we deselected the main image, set the first other selected image as main
      const wasMain = prev.imagesList[index].isMain && prev.imagesList[index].isSelected;
      if (wasMain) {
        const firstSelected = newList.find(img => img.isSelected);
        if (firstSelected) {
          firstSelected.isMain = true;
        }
      }

      return { ...prev, imagesList: newList };
    });
  };

  const setImageAsMain = (index) => {
    setClaimData(prev => {
      const newList = prev.imagesList.map((img, idx) => ({
        ...img,
        isMain: idx === index,
        isSelected: idx === index ? true : img.isSelected
      }));
      return { ...prev, imagesList: newList };
    });
  };

  const deleteCustomImage = (index) => {
    setClaimData(prev => {
      const newList = prev.imagesList.filter((_, idx) => idx !== index);
      // If we deleted the main image, make sure another one is selected as main
      if (prev.imagesList[index].isMain) {
        const firstSelected = newList.find(img => img.isSelected);
        if (firstSelected) {
          firstSelected.isMain = true;
        }
      }
      return { ...prev, imagesList: newList };
    });
  };

  const addVariantRow = () => {
    setClaimData(prev => ({
      ...prev,
      variants: [
        ...prev.variants,
        { id: Date.now(), name: "", price: "", salePrice: "", stock: "", sku: "" }
      ]
    }));
  };

  const removeVariantRow = (id) => {
    setClaimData(prev => ({
      ...prev,
      variants: prev.variants.filter(v => v.id !== id)
    }));
  };

  const updateVariantField = (id, field, value) => {
    setClaimData(prev => ({
      ...prev,
      variants: prev.variants.map(v => v.id === id ? { ...v, [field]: value } : v)
    }));
  };

  const handleClaimSubmit = async (e) => {
    e.preventDefault();
    if (!claimData.name || !claimData.name.trim()) {
      toast.error("Please enter a valid product title.");
      return;
    }
    const hasVariants = claimData.variants.length > 0;
    if (!hasVariants) {
      if (!claimData.price || Number(claimData.price) <= 0) {
        toast.error("Please enter a valid selling price.");
        return;
      }
      if (claimData.stock === "" || Number(claimData.stock) < 0) {
        toast.error("Please enter a valid stock level.");
        return;
      }
    }

    // Variants left without a price are simply not added (the admin's suggested
    // variants are optional), so only priced rows are validated and sent.
    const pricedVariants = claimData.variants.filter((v) => Number(v.price) > 0);
    const badSaleVariant = pricedVariants.find((v) => Number(v.salePrice) > 0 && Number(v.salePrice) >= Number(v.price));
    if (badSaleVariant) {
      toast.error(`The discount price of "${badSaleVariant.name.trim() || "a variant"}" must be lower than its price.`);
      return;
    }
    if (!hasVariants && Number(claimData.salePrice) > 0 && Number(claimData.salePrice) >= Number(claimData.price)) {
      toast.error("The discount price must be lower than the selling price.");
      return;
    }
    if (hasVariants) {
      if (pricedVariants.length === 0) {
        toast.error("Set a price for at least one variant, or remove all variants to sell with a single price.");
        return;
      }
      for (const v of pricedVariants) {
        if (!v.name.trim()) {
          toast.error("Please give every priced variant a name.");
          return;
        }
        if (v.stock === "" || Number(v.stock) < 0) {
          toast.error(`Please set the stock for the "${v.name.trim()}" variant.`);
          return;
        }
      }
      const variantNames = pricedVariants.map((v) => v.name.trim().toLowerCase());
      if (new Set(variantNames).size !== variantNames.length) {
        toast.error("Variant names must be different from each other.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const selectedMainImage = claimData.imagesList.find(img => img.isSelected && img.isMain)?.url;
      const selectedGallery = claimData.imagesList
        .filter(img => img.isSelected && !img.isMain)
        .map(img => img.url);

      if (!selectedMainImage) {
        toast.error("Please select at least one cover photo.");
        setIsSubmitting(false);
        return;
      }

      const base = hasVariants
        ? deriveFromVariants(pricedVariants)
        : {
            price: Number(claimData.price),
            salePrice: Number(claimData.salePrice) || 0,
            stock: Number(claimData.stock),
          };

      const payload = {
        catalogProductId: selectedProduct._id || selectedProduct.id,
        name: claimData.name.trim(),
        price: base.price,
        salePrice: base.salePrice,
        stock: base.stock,
        sku: claimData.sku.trim(),
        mainImage: selectedMainImage,
        galleryImages: selectedGallery,
        variants: pricedVariants.map(v => ({
          name: v.name.trim(),
          price: Number(v.price),
          salePrice: Number(v.salePrice) || 0,
          stock: Number(v.stock),
          sku: v.sku.trim()
        })),
        isSignatureProduct: claimData.isSignatureProduct,
        addons: claimData.addons
      };

      const res = await sellerApi.claimCatalogProduct(payload);
      if (res.data.success) {
        toast.success("Product successfully added to your store!");
        setIsClaimModalOpen(false);
        navigate("/seller/products");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to claim product");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      <StoreCatalogImportPanel alwaysShow />

      {/* Top Banner Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            Browse Master Catalog
            <Badge variant="success" className="text-[9px] px-1.5 py-0 font-bold uppercase tracking-wider">
              Easy Selling
            </Badge>
          </h1>
          <p className="text-gray-500 mt-1">
            Pick pre-approved products from our centralized database and start selling instantly.
          </p>
        </div>
        {selectedItems.length > 0 && (
          <button
            onClick={openBulkReview}
            disabled={isBulkSubmitting}
            className="px-5 py-2.5 bg-black text-white hover:bg-slate-800 rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all disabled:opacity-50"
          >
            <HiOutlineSquaresPlus className="h-5 w-5" />
            <span>Clone {selectedItems.length} Products</span>
          </button>
        )}
      </div>

      {/* Filters & Search */}
      <div className="sm:border sm:border-slate-100 sm:shadow-sm sm:p-3 sm:bg-white/60 sm:rounded-2xl backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row gap-3 items-center">
          <div className="relative flex-1 group w-full">
            <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 group-focus-within:text-black transition-all" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search master catalog products..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-100/50 sm:bg-slate-100/50 bg-white border border-slate-200 sm:border-none rounded-xl text-xs font-semibold text-slate-700 placeholder:text-slate-400 focus:ring-2 focus:ring-black/5 transition-all outline-none"
            />
          </div>
          <div className="flex flex-row gap-2 shrink-0 w-full lg:w-auto">
            {catalogItems.length > 0 && catalogItems.some(i => !i.isClaimed) && (
              <button
                onClick={() => {
                  const claimableItems = catalogItems.filter(i => !i.isClaimed);
                  if (selectedItems.length === claimableItems.length && claimableItems.length > 0) {
                    setSelectedItems([]);
                  } else {
                    setSelectedItems(claimableItems.map(item => item._id || item.id));
                  }
                }}
                className="px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                {selectedItems.length === catalogItems.filter(i => !i.isClaimed).length && catalogItems.filter(i => !i.isClaimed).length > 0 ? "Deselect All" : "Select All"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsListView((v) => !v)}
              className="flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              {isListView ? <HiOutlineSquares2X2 className="h-4 w-4" /> : <HiOutlineListBullet className="h-4 w-4" />}
              {isListView ? "Grid view" : "List view"}
            </button>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="flex-1 min-w-0 lg:flex-none px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:ring-2 focus:ring-black/5 outline-none appearance-none cursor-pointer"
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
        </div>
      </div>

      {/* Products Grid */}
      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-6">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="animate-pulse bg-white border border-slate-100 rounded-2xl p-3 sm:p-4 space-y-4">
              <div className="aspect-square sm:h-44 bg-slate-200 rounded-lg" />
              <div className="h-4 bg-slate-200 rounded w-2/3" />
              <div className="h-3 bg-slate-200 rounded w-1/2" />
              <div className="h-8 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      ) : catalogItems.length === 0 ? (
        <div className="p-8 sm:p-12 text-center border border-slate-100 rounded-2xl bg-white">
          <HiOutlineInboxStack className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-800">No Catalog Products Available</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            There are currently no products in the master catalog matching your search filters.
          </p>
        </div>
      ) : (
        <div className={isListView ? "flex flex-col gap-2" : "grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-6"}>
          {catalogItems.map((item) => (
            <div
              key={item._id || item.id}
              className={`border border-slate-100 rounded-2xl shadow-sm hover:shadow-xl p-2.5 sm:p-4 flex justify-between group bg-white transition-all duration-300 relative ${isListView ? "flex-row items-center gap-3" : "flex-col"}`}
            >
              <div className={isListView ? "flex flex-1 min-w-0 items-center gap-3" : "space-y-3"}>
                {/* Image */}
                <div className={`rounded-lg overflow-hidden bg-slate-50 border border-slate-200 relative shrink-0 ${isListView ? "h-16 w-16 sm:h-20 sm:w-20" : "aspect-square sm:aspect-auto sm:h-44"}`}>
                  {!item.isClaimed && (
                    <input
                      type="checkbox"
                      className="absolute top-2 right-2 z-20 w-5 h-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer shadow-sm"
                      checked={selectedItems.includes(item._id || item.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedItems(prev => [...prev, item._id || item.id]);
                        } else {
                          setSelectedItems(prev => prev.filter(id => id !== (item._id || item.id)));
                        }
                      }}
                    />
                  )}
                  <img
                    src={item.mainImage || "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&q=80&w=200&h=200"}
                    alt={item.name}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  {item.brand && !isListView && (
                    <span className="absolute top-2 left-2 text-[9px] font-bold text-slate-900 bg-white px-2 py-0.5 rounded shadow-sm uppercase tracking-wider">
                      {item.brand}
                    </span>
                  )}
                </div>

                {/* Info */}
                <div className="min-w-0">
                  <div className="text-[9px] sm:text-[10px] font-bold text-indigo-600 uppercase tracking-widest line-clamp-1">
                    {item.categoryId?.name || "Category"}
                    {isListView && item.brand ? ` · ${item.brand}` : ""}
                  </div>
                  <h3 className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2 mt-0.5 group-hover:text-black transition-colors" title={item.name}>
                    {item.name}
                  </h3>
                  <p className="text-[10px] sm:text-xs text-slate-400 line-clamp-2 mt-1" title={item.description}>
                    {item.description}
                  </p>
                </div>
              </div>

              {/* Action */}
              <div className={`flex gap-2 ${isListView ? "shrink-0" : "pt-3 sm:pt-4 mt-auto"}`}>
                <button
                  onClick={() => setViewItem(item)}
                  className={`flex items-center justify-center gap-1 transition-colors py-2 px-3 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 ${isListView ? "whitespace-nowrap" : ""}`}
                >
                  <HiOutlineEye className="h-3 w-3 sm:h-4 sm:w-4" />
                  {isListView && <span>View</span>}
                </button>
                <button
                  onClick={() => !item.isClaimed && openClaimModal(item)}
                  disabled={item.isClaimed}
                  className={`flex-1 flex items-center justify-center gap-1 transition-colors py-2 rounded-lg text-xs font-semibold ${isListView ? "px-3 sm:px-6 whitespace-nowrap " : ""}${
                    item.isClaimed
                      ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                      : "bg-black text-white hover:bg-slate-800"
                  }`}
                >
                  {item.isClaimed ? <HiOutlineSparkles className="h-3 w-3 sm:h-4 sm:w-4" /> : <HiOutlinePlus className="h-3 w-3 sm:h-4 sm:w-4" />}
                  <span>{item.isClaimed ? "Already Added" : "Add this"}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* View Full Details Modal */}
      <AnimatePresence>
        {viewItem && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 overflow-hidden overscroll-contain">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setViewItem(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-2xl relative z-10 bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between p-5 border-b border-slate-100 shrink-0">
                <div>
                  <h3 className="text-base font-bold text-gray-900">{viewItem.name}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {[viewItem.headerId?.name, viewItem.categoryId?.name, viewItem.subcategoryId?.name].filter(Boolean).join(" / ") || "Category"}
                  </p>
                </div>
                <button onClick={() => setViewItem(null)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400">
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar-light" data-lenis-prevent data-lenis-prevent-touch data-lenis-prevent-wheel>
                <div className="flex gap-4 flex-wrap">
                  {[viewItem.mainImage, ...(viewItem.galleryImages || [])].filter(Boolean).map((url, idx) => (
                    <img key={idx} src={url} alt={viewItem.name} className="h-24 w-24 object-cover rounded-lg border border-slate-200 bg-slate-50" />
                  ))}
                </div>

                {viewItem.description && (
                  <p className="text-sm text-slate-600">{viewItem.description}</p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {viewItem.brand && <DetailField label="Brand" value={viewItem.brand} />}
                  {(viewItem.weight || viewItem.unit) && <DetailField label="Weight / Unit" value={`${viewItem.weight || ""} ${viewItem.unit || ""}`.trim()} />}
                  {viewItem.netQuantity != null && <DetailField label="Net Quantity" value={viewItem.netQuantity} />}
                  {viewItem.hsnCode && <DetailField label="HSN Code" value={viewItem.hsnCode} />}
                  {viewItem.foodType && <DetailField label="Food Type" value={viewItem.foodType.replace("_", " ")} />}
                  {viewItem.gstStatus && <DetailField label="GST Status" value={viewItem.gstStatus.replace("_", " ")} />}
                  {viewItem.gstSlabOverride != null && <DetailField label="GST Slab" value={`${viewItem.gstSlabOverride}%`} />}
                  {viewItem.isTaxInclusive && <DetailField label="Tax Inclusive" value="Yes" />}
                  {viewItem.barcode && <DetailField label="Barcode" value={viewItem.barcode} />}
                  {viewItem.variableWeight && <DetailField label="Variable Weight" value="Yes" />}
                  {viewItem.preparationTimeMinutes != null && <DetailField label="Prep Time" value={`${viewItem.preparationTimeMinutes} min`} />}
                  {viewItem.returnPolicy && viewItem.returnPolicy !== "inherit" && <DetailField label="Return Policy" value={viewItem.returnPolicy.replace("_", " ")} />}
                </div>

                {(viewItem.handlingFlags?.perishable || viewItem.handlingFlags?.fragile || viewItem.handlingFlags?.keepCold) && (
                  <div className="flex flex-wrap gap-2">
                    {viewItem.handlingFlags.perishable && <span className="text-xs bg-amber-50 text-amber-700 border border-amber-100 px-2.5 py-1 rounded-lg">Perishable</span>}
                    {viewItem.handlingFlags.fragile && <span className="text-xs bg-amber-50 text-amber-700 border border-amber-100 px-2.5 py-1 rounded-lg">Fragile</span>}
                    {viewItem.handlingFlags.keepCold && <span className="text-xs bg-amber-50 text-amber-700 border border-amber-100 px-2.5 py-1 rounded-lg">Keep Cold</span>}
                  </div>
                )}

                {viewItem.dimensions && (viewItem.dimensions.weightKg != null || viewItem.dimensions.lengthCm != null || viewItem.dimensions.widthCm != null || viewItem.dimensions.heightCm != null) && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Dimensions</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      {viewItem.dimensions.weightKg != null && <DetailField label="Weight" value={`${viewItem.dimensions.weightKg} kg`} />}
                      {viewItem.dimensions.lengthCm != null && <DetailField label="Length" value={`${viewItem.dimensions.lengthCm} cm`} />}
                      {viewItem.dimensions.widthCm != null && <DetailField label="Width" value={`${viewItem.dimensions.widthCm} cm`} />}
                      {viewItem.dimensions.heightCm != null && <DetailField label="Height" value={`${viewItem.dimensions.heightCm} cm`} />}
                    </div>
                  </div>
                )}

                {viewItem.deliveryOptions?.mode === "override" && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Delivery Options</p>
                    <div className="flex flex-wrap gap-2">
                      {viewItem.deliveryOptions.customerPickup && <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">Customer Pickup</span>}
                      {viewItem.deliveryOptions.sellerDelivery && <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">Seller Delivery</span>}
                      {viewItem.deliveryOptions.platformLogistics && <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">Platform Logistics</span>}
                    </div>
                  </div>
                )}

                {Array.isArray(viewItem.tags) && viewItem.tags.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Tags</p>
                    <div className="flex flex-wrap gap-2">
                      {viewItem.tags.map((t, idx) => <span key={idx} className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">{t}</span>)}
                    </div>
                  </div>
                )}

                {Array.isArray(viewItem.alternativeNames) && viewItem.alternativeNames.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Also Known As</p>
                    <div className="flex flex-wrap gap-2">
                      {viewItem.alternativeNames.map((n, idx) => <span key={idx} className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">{n}</span>)}
                    </div>
                  </div>
                )}

                {Array.isArray(viewItem.localizedNames) && viewItem.localizedNames.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Localized Names</p>
                    <div className="flex flex-wrap gap-2">
                      {viewItem.localizedNames.map((ln, idx) => (
                        <span key={idx} className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">{ln.languageCode}: {ln.name}</span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(viewItem.variants) && viewItem.variants.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Variants</p>
                    <div className="flex flex-wrap gap-2">
                      {viewItem.variants.map((v, idx) => (
                        <span key={idx} className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
                          {[v.name, v.weight].filter(Boolean).join(" · ") || "Variant"}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {viewItem.legal && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Legal &amp; Safety</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      {viewItem.legal.fssaiLicenseNumber && <DetailField label="FSSAI License" value={viewItem.legal.fssaiLicenseNumber} />}
                      {viewItem.legal.countryOfOrigin && <DetailField label="Country of Origin" value={viewItem.legal.countryOfOrigin} />}
                      {viewItem.legal.manufacturerPacker && <DetailField label="Manufacturer / Packer" value={viewItem.legal.manufacturerPacker} />}
                      {viewItem.legal.batchNumber && <DetailField label="Batch Number" value={viewItem.legal.batchNumber} />}
                      {viewItem.legal.fssaiLicenseExpiry && <DetailField label="FSSAI Expiry" value={new Date(viewItem.legal.fssaiLicenseExpiry).toLocaleDateString()} />}
                      {viewItem.legal.manufactureDate && <DetailField label="Manufacture Date" value={new Date(viewItem.legal.manufactureDate).toLocaleDateString()} />}
                      {viewItem.legal.expiryDate && <DetailField label="Best Before / Expiry" value={new Date(viewItem.legal.expiryDate).toLocaleDateString()} />}
                      {viewItem.legal.ageRestricted && <DetailField label="Age Restricted" value="Yes" />}
                      {viewItem.legal.prescriptionOnly && <DetailField label="Prescription Only" value="Yes" />}
                    </div>
                    {viewItem.legal.ingredients && (
                      <p className="text-xs text-slate-500 mt-2"><span className="font-bold">Ingredients: </span>{viewItem.legal.ingredients}</p>
                    )}
                    {Array.isArray(viewItem.legal.allergens) && viewItem.legal.allergens.length > 0 && (
                      <p className="text-xs text-slate-500 mt-1"><span className="font-bold">Allergens: </span>{viewItem.legal.allergens.join(", ")}</p>
                    )}
                    {viewItem.legal.storageInstructions && (
                      <p className="text-xs text-slate-500 mt-1"><span className="font-bold">Storage: </span>{viewItem.legal.storageInstructions}</p>
                    )}
                  </div>
                )}

                {viewItem.productDisclaimer && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg p-3">{viewItem.productDisclaimer}</p>
                )}
              </div>

              <div className="p-5 border-t border-slate-100 shrink-0">
                <button
                  onClick={() => {
                    const item = viewItem;
                    setViewItem(null);
                    if (!item.isClaimed) openClaimModal(item);
                  }}
                  disabled={viewItem.isClaimed}
                  className={`w-full flex items-center justify-center gap-1 py-2.5 rounded-lg text-xs font-semibold ${
                    viewItem.isClaimed ? "bg-slate-100 text-slate-400 cursor-not-allowed" : "bg-black text-white hover:bg-slate-800"
                  }`}
                >
                  {viewItem.isClaimed ? "Already Added" : "Add this"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Claim Customization Modal */}
      <AnimatePresence>
        {isClaimModalOpen && selectedProduct && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 overflow-hidden overscroll-contain">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsClaimModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-4xl relative z-10 bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between p-5 border-b border-slate-100">
                <div className="flex items-center space-x-3">
                  <div className="h-10 w-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
                    <HiOutlineInboxStack className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">
                      Configure Listing details
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      You are adding {selectedProduct.name} to your shop.
                    </p>
                  </div>
                </div>
                <button onClick={() => setIsClaimModalOpen(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400">
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              {/* Form Scroll Container */}
              <form onSubmit={handleClaimSubmit} className="flex-1 flex flex-col overflow-hidden">
                <div 
                  className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar-light"
                  data-lenis-prevent
                  data-lenis-prevent-touch
                  data-lenis-prevent-wheel
                >
                  {/* Canonical Preview (Read Only) */}
                <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex gap-4">
                  <img
                    src={selectedProduct.mainImage}
                    alt={selectedProduct.name}
                    className="h-20 w-20 object-cover rounded-lg border border-slate-200 bg-white shrink-0"
                  />
                  <div>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Master Product Details (Read-Only)</p>
                    <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{selectedProduct.name}</h4>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{selectedProduct.description}</p>
                    <div className="flex gap-2 mt-2">
                      <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded font-bold uppercase">
                        {selectedProduct.brand || "No Brand"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 text-[11px]">
                      <div>
                        <span className="text-slate-400 font-bold uppercase tracking-wider">Category: </span>
                        <span className="text-slate-700 font-semibold">{selectedProduct.categoryId?.name || "—"}</span>
                      </div>
                      {selectedProduct.weight && (
                        <div>
                          <span className="text-slate-400 font-bold uppercase tracking-wider">Weight/Pack: </span>
                          <span className="text-slate-700 font-semibold">{selectedProduct.weight}</span>
                        </div>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-slate-600">
                      <span className="rounded bg-white px-2 py-1">HSN: {selectedProduct.hsnCode || "—"}</span>
                      <span className="rounded bg-white px-2 py-1">GST: {selectedProduct.gstStatus || "—"}{selectedProduct.gstSlabOverride != null ? ` · ${selectedProduct.gstSlabOverride}%` : ""}</span>
                      <span className="rounded bg-white px-2 py-1">Unit: {selectedProduct.netQuantity || "—"} {selectedProduct.unit || ""}</span>
                      <span className="rounded bg-white px-2 py-1">Origin: {selectedProduct.legal?.countryOfOrigin || "—"}</span>
                      <span className="rounded bg-white px-2 py-1">FSSAI: {selectedProduct.legal?.fssaiLicenseNumber || (selectedProduct.legal?.inheritStoreFssai ? "Store licence" : "—")}</span>
                      <span className="rounded bg-white px-2 py-1">Search names: {(selectedProduct.alternativeNames || selectedProduct.searchSynonyms || []).join(", ") || "—"}</span>
                    </div>
                  </div>
                </div>

                {/* Listing Title configuration */}
                <div className="flex flex-col space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Product Listing Title *</label>
                  <input
                    type="text"
                    value={claimData.name}
                    onChange={(e) => setClaimData(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                    placeholder="e.g. Fresh Red Apple"
                    required
                  />
                  {((selectedProduct.alternativeNames && selectedProduct.alternativeNames.length > 0) || selectedProduct.name) && (
                    <div className="flex flex-wrap gap-1.5 items-center mt-1">
                      <span className="text-[9px] text-slate-400 font-semibold uppercase tracking-wider">Suggestions:</span>
                      {[selectedProduct.name, ...(selectedProduct.alternativeNames || [])].map((sName, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setClaimData(prev => ({ ...prev, name: sName }))}
                          className={`text-[9.5px] font-bold px-3 py-1 rounded-full transition-all border ${
                            claimData.name === sName 
                              ? 'bg-black border-black text-white shadow-sm'
                              : 'bg-white border-slate-200 text-slate-600 hover:border-slate-350'
                          }`}
                        >
                          {sName}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Images Selection & Upload Grid */}
                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Product Images Selection</h4>
                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                      Select which images to display on your listing. Click an image to select/deselect it, set one as Main cover, or upload your own.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    {claimData.imagesList.map((img, idx) => (
                      <div
                        key={idx}
                        className={`relative aspect-square rounded-xl overflow-hidden border-2 bg-white transition-all group ${
                          img.isSelected 
                            ? "border-black shadow-sm" 
                            : "border-slate-200 opacity-60 hover:opacity-85"
                        }`}
                      >
                        {/* Image Preview */}
                        <img
                          src={img.url}
                          alt={`Product ${idx}`}
                          className="w-full h-full object-cover cursor-pointer"
                          onClick={() => toggleImageSelection(idx)}
                        />

                        {/* Top-Right Toggle Checkbox */}
                        <button
                          type="button"
                          onClick={() => toggleImageSelection(idx)}
                          className={`absolute top-2 right-2 h-5 w-5 rounded-full flex items-center justify-center border z-10 transition-all ${
                            img.isSelected
                              ? "bg-black border-black text-white"
                              : "bg-white/85 border-slate-350 text-transparent"
                          }`}
                        >
                          <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20">
                            <path d="M0 11l2-2 5 5L18 3l2 2L7 18z" />
                          </svg>
                        </button>

                        {/* Star/Main Badge in Bottom-Left */}
                        {img.isSelected && (
                          <div className="absolute bottom-2 left-2 z-10">
                            {img.isMain ? (
                              <span className="text-[9px] font-bold bg-black text-white px-2 py-0.5 rounded-full uppercase tracking-wider shadow">
                                Cover Photo
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setImageAsMain(idx)}
                                className="text-[9px] font-bold bg-white text-slate-700 border border-slate-255/80 hover:bg-slate-50 px-2 py-0.5 rounded-full uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity shadow"
                              >
                                Set Cover
                              </button>
                            )}
                          </div>
                        )}

                        {/* Delete Button for Custom Images */}
                        {!img.isCatalog && (
                          <button
                            type="button"
                            onClick={() => deleteCustomImage(idx)}
                            className="absolute top-2 left-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600 transition-colors z-10 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <HiOutlineXMark className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}

                    {/* Upload Custom Image card */}
                    <div className="aspect-square border-2 border-dashed border-slate-350 rounded-xl flex flex-col items-center justify-center bg-white hover:bg-slate-100/50 transition-colors relative cursor-pointer">
                      <label className="cursor-pointer flex flex-col items-center justify-center w-full h-full">
                        <HiOutlinePhoto className="h-7 w-7 text-slate-400 mb-1" />
                        <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide">Upload Custom</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleSingleImageUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Seller Config */}
                {claimData.variants.length === 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Selling Price (₹) *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                      <input
                        type="number"
                        value={claimData.price}
                        onChange={(e) => setClaimData(prev => ({ ...prev, price: e.target.value }))}
                        className="w-full pl-7 pr-4 py-2.5 bg-slate-100 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                        placeholder="e.g. 999"
                        required
                        min="1"
                      />
                    </div>
                    {commissionInfo && (
                      <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                        You'll receive <span className="font-bold text-emerald-600">₹{commissionInfo.sellerReceives?.toFixed(2)}</span>
                        {" "}after ₹{commissionInfo.platformCommission?.toFixed(2)} platform commission
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Discount/Sale Price (₹, Optional)</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                      <input
                        type="number"
                        value={claimData.salePrice}
                        onChange={(e) => setClaimData(prev => ({ ...prev, salePrice: e.target.value }))}
                        className="w-full pl-7 pr-4 py-2.5 bg-slate-100 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                        placeholder="e.g. 799"
                      />
                    </div>
                  </div>
                </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {claimData.variants.length === 0 && (
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Stock Available *</label>
                    <input
                      type="number"
                      value={claimData.stock}
                      onChange={(e) => setClaimData(prev => ({ ...prev, stock: e.target.value }))}
                      className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                      placeholder="e.g. 50"
                      required
                      min="0"
                    />
                  </div>
                  )}

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Seller SKU (Optional)</label>
                    <input
                      type="text"
                      value={claimData.sku}
                      onChange={(e) => setClaimData(prev => ({ ...prev, sku: e.target.value }))}
                      className="w-full px-4 py-2.5 bg-slate-100 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-black/5"
                      placeholder="Leave blank for auto SKU"
                    />
                  </div>
                </div>

                {/* Seller Variants Section */}
                <div className="space-y-4 pt-2">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Store Variants {claimData.variants.length > 0 ? "" : "(Optional)"}</label>
                    <button
                      type="button"
                      onClick={addVariantRow}
                      className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                    >
                      <HiOutlinePlus className="h-4 w-4" />
                      <span>Add Variant</span>
                    </button>
                  </div>
                  {claimData.variants.length > 0 && (
                    <p className="text-[11px] font-medium text-slate-500 -mt-2">
                      Price the variants you sell — any variant left without a price is not added, and you can add your own with "Add Variant". The price customers see on the listing is the lowest variant price.
                    </p>
                  )}

                  {claimData.variants.length > 0 && (
                    <div className="space-y-3">
                      <datalist id="variant-suggestions">
                        <option value="100g" />
                        <option value="250g" />
                        <option value="500g" />
                        <option value="1kg" />
                        <option value="2kg" />
                        <option value="5kg" />
                        <option value="1 Pack" />
                        <option value="2 Pack" />
                        <option value="1 Piece" />
                        <option value="1 Dozen" />
                        <option value="250ml" />
                        <option value="500ml" />
                        <option value="1L" />
                        <option value="Small" />
                        <option value="Medium" />
                        <option value="Large" />
                      </datalist>
                      {claimData.variants.map((v) => (
                        <div key={v.id} className="grid grid-cols-1 md:grid-cols-5 gap-3 border border-slate-100 p-3 rounded-lg bg-slate-50/50 items-end relative">
                          <button
                            type="button"
                            onClick={() => removeVariantRow(v.id)}
                            className="absolute -top-2 -right-2 bg-red-100 text-red-600 rounded-full p-1 hover:bg-red-200 transition-all border border-red-200"
                          >
                            <HiOutlineXMark className="h-3.5 w-3.5" />
                          </button>

                          <div className="flex flex-col space-y-1">
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Variant Name *</span>
                            <input
                              type="text"
                              list="variant-suggestions"
                              value={v.name}
                              onChange={(e) => updateVariantField(v.id, "name", e.target.value)}
                              placeholder="e.g. 1kg, 1 Pack"
                              className="px-3 py-1.5 bg-white border border-slate-200 rounded text-xs font-semibold outline-none"
                            />
                          </div>

                          <div className="flex flex-col space-y-1">
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Price (₹)</span>
                            <input
                              type="number"
                              value={v.price}
                              onChange={(e) => updateVariantField(v.id, "price", e.target.value)}
                              placeholder="₹"
                              className="px-3 py-1.5 bg-white border border-slate-200 rounded text-xs font-semibold outline-none"
                            />
                          </div>

                          <div className="flex flex-col space-y-1">
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Discount Price</span>
                            <input
                              type="number"
                              value={v.salePrice}
                              onChange={(e) => updateVariantField(v.id, "salePrice", e.target.value)}
                              placeholder="₹"
                              className="px-3 py-1.5 bg-white border border-slate-200 rounded text-xs font-semibold outline-none"
                            />
                          </div>

                          <div className="flex flex-col space-y-1">
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Stock</span>
                            <input
                              type="number"
                              value={v.stock}
                              onChange={(e) => updateVariantField(v.id, "stock", e.target.value)}
                              placeholder="Quantity"
                              className="px-3 py-1.5 bg-white border border-slate-200 rounded text-xs font-semibold outline-none"
                            />
                          </div>

                          <div className="flex flex-col space-y-1">
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Variant SKU</span>
                            <input
                              type="text"
                              value={v.sku}
                              onChange={(e) => updateVariantField(v.id, "sku", e.target.value)}
                              placeholder="SKU"
                              className="px-3 py-1.5 bg-white border border-slate-200 rounded text-xs font-semibold outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Signature Product Toggle */}
                <div className="flex items-center space-x-3 pt-4 border-t border-slate-100">
                  <input
                    type="checkbox"
                    id="signatureProduct"
                    checked={claimData.isSignatureProduct}
                    onChange={(e) => setClaimData(prev => ({ ...prev, isSignatureProduct: e.target.checked }))}
                    className="w-5 h-5 rounded border-slate-305 text-indigo-600 focus:ring-indigo-600/20 transition-all cursor-pointer"
                  />
                  <div className="flex flex-col">
                    <label htmlFor="signatureProduct" className="text-xs font-bold text-slate-800 cursor-pointer">
                      Mark as Signature Product
                    </label>
                    <span className="text-[10px] text-slate-500 font-semibold">This product will be highlighted on your store and the main home page.</span>
                  </div>
                </div>

                {/* Product Add-ons Selection */}
                <div className="space-y-4 pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <HiOutlineSparkles className="h-4 w-4 text-indigo-600" />
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Product Add-ons</h4>
                      <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                        Select items to recommend when customers buy this product (e.g. Sprite with Pizza).
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-48 overflow-y-auto p-1 border border-slate-150 rounded-xl bg-slate-50/50">
                    {sellerProducts.length === 0 ? (
                      <p className="text-[11px] text-slate-500 col-span-full p-2 italic text-center">
                        No other products available. Add more products first to use them as add-ons.
                      </p>
                    ) : (
                      sellerProducts.map(prod => {
                        const isSelected = claimData.addons.includes(prod._id);
                        return (
                          <div 
                            key={prod._id}
                            onClick={() => {
                              setClaimData(prev => ({
                                ...prev,
                                addons: isSelected 
                                  ? prev.addons.filter(id => id !== prod._id) 
                                  : [...prev.addons, prod._id]
                              }))
                            }}
                            className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all text-left ${
                              isSelected ? "border-indigo-600 bg-indigo-50/50 ring-1 ring-indigo-600" : "border-slate-200 hover:border-slate-350 bg-white"
                            }`}
                          >
                            <div className="w-8 h-8 rounded bg-slate-100 overflow-hidden flex-shrink-0">
                              {prod.mainImage || prod.image ? (
                                <img src={prod.mainImage || prod.image} alt={prod.name} className="w-full h-full object-cover" />
                              ) : (
                                <HiOutlinePhoto className="w-full h-full p-2 text-slate-300" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-[10px] font-bold text-slate-800 truncate">{prod.name}</p>
                              <p className="text-[9px] text-slate-500 font-semibold">₹{prod.price}</p>
                            </div>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                              isSelected ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300 text-transparent"
                            }`}>
                              <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
                
                </div>

                {/* Footer buttons inside form */}
                <div className="flex items-center justify-end border-t border-slate-100 p-5 space-x-3 bg-slate-50/50">
                  <button
                    type="button"
                    onClick={() => setIsClaimModalOpen(false)}
                    className="px-4 py-2 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-xs font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 bg-black text-white hover:bg-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSubmitting && <HiOutlineArrowPath className="h-4 w-4 animate-spin" />}
                    <span>Add to My Store</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Bulk Clone Review Modal */}
      <AnimatePresence>
        {isBulkReviewOpen && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 overflow-hidden overscroll-contain">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsBulkReviewOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-2xl relative z-10 bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between p-5 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    Set price &amp; stock for {bulkReviewItems.length} products
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Set your selling price and starting stock. For items with variants, price the ones you sell.
                  </p>
                </div>
                <button onClick={() => setIsBulkReviewOpen(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400">
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {bulkReviewItems.map((item) => (
                  <div key={item.catalogProductId} className="border border-slate-100 rounded-xl p-3 space-y-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={item.mainImage}
                        alt={item.name}
                        className="h-12 w-12 rounded-lg object-cover bg-slate-50 flex-shrink-0"
                      />
                      <p className="flex-1 text-sm font-semibold text-slate-800 truncate">{item.name}</p>
                      {item.variants.length === 0 && (
                        <>
                          <div className="w-28">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Price</label>
                            <input
                              type="number"
                              min="1"
                              value={item.price}
                              onChange={(e) => updateBulkReviewItem(item.catalogProductId, "price", e.target.value)}
                              placeholder="Price"
                              className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </div>
                          <div className="w-28">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Discount</label>
                            <input
                              type="number"
                              min="0"
                              value={item.salePrice}
                              onChange={(e) => updateBulkReviewItem(item.catalogProductId, "salePrice", e.target.value)}
                              placeholder="Optional"
                              className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </div>
                          <div className="w-24">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Stock</label>
                            <input
                              type="number"
                              min="0"
                              value={item.stock}
                              onChange={(e) => updateBulkReviewItem(item.catalogProductId, "stock", e.target.value)}
                              placeholder="Stock"
                              className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <details className="rounded-lg bg-slate-50 px-3 py-2 text-[10px] text-slate-600">
                      <summary className="cursor-pointer font-bold uppercase tracking-wide">Catalogue legal, search &amp; tax snapshot</summary>
                      <div className="mt-2 grid gap-1 sm:grid-cols-3">
                        <span>HSN: {item.canonical?.hsnCode || "—"}</span>
                        <span>GST: {item.canonical?.gstStatus || "—"}{item.canonical?.gstSlabOverride != null ? ` · ${item.canonical.gstSlabOverride}%` : ""}</span>
                        <span>Unit: {item.canonical?.netQuantity || "—"} {item.canonical?.unit || ""}</span>
                        <span>Origin: {item.canonical?.legal?.countryOfOrigin || "—"}</span>
                        <span>FSSAI: {item.canonical?.legal?.fssaiLicenseNumber || (item.canonical?.legal?.inheritStoreFssai ? "Store licence" : "—")}</span>
                        <span>Names: {(item.canonical?.alternativeNames || item.canonical?.searchSynonyms || []).join(", ") || "—"}</span>
                      </div>
                    </details>

                    {item.variants.length > 0 && (
                      <div className="space-y-2 pl-2 border-l-2 border-slate-100">
                        <p className="text-[10px] font-medium text-slate-500">
                          Price the variants you sell. Variants left without a price are not added.
                        </p>
                        {item.variants.map((v) => (
                          <div
                            key={v.id}
                            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_6rem_5rem_auto]"
                          >
                            <div className="col-span-4 min-w-0 sm:col-span-1">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Variant</label>
                              <input
                                type="text"
                                value={v.name}
                                onChange={(e) => updateBulkVariant(item.catalogProductId, v.id, "name", e.target.value)}
                                placeholder="e.g. 1kg"
                                className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Price</label>
                              <input
                                type="number"
                                min="1"
                                value={v.price}
                                onChange={(e) => updateBulkVariant(item.catalogProductId, v.id, "price", e.target.value)}
                                placeholder="₹"
                                className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Discount</label>
                              <input
                                type="number"
                                min="0"
                                value={v.salePrice}
                                onChange={(e) => updateBulkVariant(item.catalogProductId, v.id, "salePrice", e.target.value)}
                                placeholder="₹ (opt.)"
                                className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Stock</label>
                              <input
                                type="number"
                                min="0"
                                value={v.stock}
                                onChange={(e) => updateBulkVariant(item.catalogProductId, v.id, "stock", e.target.value)}
                                placeholder="Qty"
                                className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removeBulkVariant(item.catalogProductId, v.id)}
                              aria-label={`Remove ${v.name || "variant"}`}
                              className="p-1.5 mb-0.5 text-slate-400 hover:text-red-600 rounded-lg">
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => addBulkVariant(item.catalogProductId)}
                      className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800">
                      <HiOutlinePlus className="h-3.5 w-3.5" />
                      <span>Add Variant</span>
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end border-t border-slate-100 p-5 space-x-3 bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => setIsBulkReviewOpen(false)}
                  className="px-4 py-2 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBulkClaim}
                  disabled={isBulkSubmitting}
                  className="px-5 py-2 bg-black text-white hover:bg-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isBulkSubmitting && <HiOutlineArrowPath className="h-4 w-4 animate-spin" />}
                  <span>Clone {bulkReviewItems.length} Products</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default BrowseCatalog;
