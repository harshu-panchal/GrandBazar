import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Store,
  MapPin,
  Plus,
  CheckCircle,
  Clock,
  XCircle,
  Loader2,
  Upload,
  Navigation,
} from 'lucide-react';
import { toast } from 'sonner';
import { sellerApi } from '../services/sellerApi';
import { useStoreContext } from '../context/StoreContext';
import MapPicker from '../../../shared/components/MapPicker';
import Button from '@shared/components/ui/Button';
import Card from '@shared/components/ui/Card';
import StoreCatalogImportPanel from '../components/StoreCatalogImportPanel';

const STATUS_BADGE = {
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
  pending: { label: 'Pending', className: 'bg-amber-50 text-amber-700 border-amber-100' },
  rejected: { label: 'Rejected', className: 'bg-rose-50 text-rose-700 border-rose-100' },
};

const REQUIRED_DOCS = [
  { id: 'aadhar', label: 'Aadhaar Card' },
  { id: 'pan', label: 'PAN Card' },
  { id: 'bankProof', label: 'Bank Proof' },
  { id: 'gstCertificate', label: 'GST Certificate' },
];

const INITIAL_FORM_DATA = {
  shopName: '',
  categories: [],
  description: '',
  address: '',
  locality: '',
  city: '',
  state: '',
  pincode: '',
  lat: null,
  lng: null,
  radius: 5,
  aadharNumber: '',
  panNumber: '',
  gstNumber: '',
  accountHolder: '',
  accountNumber: '',
  ifsc: '',
  bankName: '',
  customerPickup: false,
  sellerDelivery: false,
  platformLogistics: true,
  autoSwitchToPlatform: false,
};

const FULFILLMENT_TOGGLES = [
  {
    key: 'customerPickup',
    label: 'Customer Pickup',
    hint: 'Customers can collect orders from your shop',
  },
  {
    key: 'sellerDelivery',
    label: 'Seller Self Delivery',
    hint: 'You deliver orders with your own riders',
  },
  {
    key: 'platformLogistics',
    label: 'Platform Logistics',
    hint: 'Platform riders deliver to the customer',
  },
  {
    key: 'autoSwitchToPlatform',
    label: 'Auto Switch to Platform Logistics',
    hint: 'If you cannot deliver, switch to platform logistics automatically',
  },
];

const EMPTY_DOCUMENTS = { aadhar: null, pan: null, bankProof: null, gstCertificate: null };

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const KYC_TEXT_FIELDS = [
  { id: 'aadharNumber', label: 'Aadhaar Number', placeholder: '12-digit Aadhaar number', maxLength: 12, digitsOnly: true },
  { id: 'panNumber', label: 'PAN Number', placeholder: 'e.g. ABCDE1234F', maxLength: 10, uppercase: true },
  {
    id: 'gstNumber',
    label: 'GSTIN',
    placeholder: '22AAAAA0000A1Z5',
    maxLength: 15,
    uppercase: true,
    hint: 'Exactly 15 characters: 2-digit state + PAN + entity + Z + checksum digit.',
  },
  { id: 'accountHolder', label: 'Account Holder Name', placeholder: 'Name as per bank' },
  { id: 'accountNumber', label: 'Account Number', placeholder: 'Bank account number', maxLength: 18, digitsOnly: true },
  { id: 'ifsc', label: 'IFSC Code', placeholder: 'e.g. SBIN0001234', maxLength: 11, uppercase: true },
  { id: 'bankName', label: 'Bank Name', placeholder: 'e.g. State Bank of India' },
];

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function normalizeGstInput(value) {
  return String(value || '').toUpperCase().replace(/\s/g, '').slice(0, 15);
}

function validateGstNumber(value) {
  const normalized = normalizeGstInput(value);
  if (!normalized) return 'GSTIN is required.';
  if (normalized.length !== 15) {
    return `GSTIN must be 15 characters (you entered ${normalized.length}). Example: 22AAAAA0000A1Z5`;
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return 'Invalid GSTIN format. Use: 2-digit state + 10-char PAN + entity + Z + checksum (15 total).';
  }
  return null;
}

function validateKycFields(formData) {
  if (!/^\d{12}$/.test(formData.aadharNumber || '')) {
    return 'Aadhaar Number must be exactly 12 digits.';
  }
  if (!PAN_REGEX.test(formData.panNumber || '')) {
    return 'Invalid PAN format. Example: ABCDE1234F';
  }
  const accountNumber = formData.accountNumber || '';
  if (accountNumber.length < 9 || accountNumber.length > 18) {
    return 'Account Number must be 9-18 digits.';
  }
  if (!IFSC_REGEX.test(formData.ifsc || '')) {
    return 'Invalid IFSC code. Example: SBIN0001234';
  }
  return null;
}

function handleKycFieldChange(field, rawValue, setFormData) {
  let value = rawValue;
  if (field.uppercase) {
    value = value.toUpperCase();
  }
  if (field.digitsOnly) {
    value = value.replace(/\D/g, '');
  }
  if (field.id === 'gstNumber') {
    value = normalizeGstInput(value);
  }
  if (field.maxLength) {
    value = value.slice(0, field.maxLength);
  }
  setFormData((prev) => ({ ...prev, [field.id]: value }));
}

const MyStores = () => {
  const location = useLocation();
  const { stores, activeStoreId, switchStore, refreshStores, isSwitching } = useStoreContext();
  const [isLoading, setIsLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [documents, setDocuments] = useState(EMPTY_DOCUMENTS);
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  const [resubmitStoreId, setResubmitStoreId] = useState(null);
  const [manageCategoriesStore, setManageCategoriesStore] = useState(null);
  const [manageCategoriesSelected, setManageCategoriesSelected] = useState([]);
  const [isSavingCategories, setIsSavingCategories] = useState(false);

  useEffect(() => {
    if (location.state?.welcomeNewAdmin) {
      setShowCreate(true);
      toast.success('Welcome! Add your first shop to begin the approval process.');
      window.history.replaceState({}, document.title);
    }
  }, [location.state?.welcomeNewAdmin]);

  useEffect(() => {
    const load = async () => {
      try {
        await refreshStores();
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [refreshStores]);

  useEffect(() => {
    if (!showCreate && !manageCategoriesStore) return;

    const loadCategories = async () => {
      setCategoriesLoading(true);
      try {
        const response = await sellerApi.getCategoryTree();
        if (!response.data.success) return;

        const raw = response.data.results || response.data.result || [];
        const options = (Array.isArray(raw) ? raw : [])
          .filter((item) => item?.type === 'header' && item?.status !== 'inactive')
          .map((item) => item.name)
          .filter((name) => name && String(name).toLowerCase() !== 'all');

        setCategoryOptions(options);
      } catch (error) {
        console.error('Failed to load categories:', error);
        toast.error('Could not load categories');
      } finally {
        setCategoriesLoading(false);
      }
    };

    loadCategories();
  }, [showCreate, manageCategoriesStore]);

  const handleLocationSelect = (location) => {
    setFormData((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      radius: location.radius,
      address: location.address,
      locality: location.locality || prev.locality,
      city: location.city || prev.city,
      state: location.state || prev.state,
      pincode: location.pincode || prev.pincode,
    }));
  };

  const handleToggleActive = async (storeId) => {
    try {
      await sellerApi.toggleStoreActive(storeId);
      toast.success('Store open/close status updated');
      await refreshStores();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update store');
    }
  };

  const toggleCategory = (name) => {
    setFormData((prev) => {
      const selected = prev.categories.includes(name)
        ? prev.categories.filter((entry) => entry !== name)
        : [...prev.categories, name];
      return { ...prev, categories: selected };
    });
  };

  const buildStoreFormPayload = () => {
    const payload = new FormData();
    Object.entries(formData).forEach(([key, value]) => {
      if (key === 'categories') return;
      if (typeof value === 'boolean') {
        payload.append(key, value ? 'true' : 'false');
        return;
      }
      if (value !== null && value !== undefined && value !== '') {
        payload.append(key, value);
      }
    });
    formData.categories.forEach((categoryName) => {
      payload.append('categories', categoryName);
    });
    Object.entries(documents).forEach(([key, file]) => {
      if (file) payload.append(key, file);
    });
    return payload;
  };

  const assertFulfillmentSelection = () => {
    if (
      !formData.customerPickup &&
      !formData.sellerDelivery &&
      !formData.platformLogistics
    ) {
      toast.error('Enable at least one: Customer Pickup, Seller Self Delivery, or Platform Logistics');
      return false;
    }
    return true;
  };

  const handleCreateStore = async (e) => {
    e.preventDefault();
    if (!formData.categories.length) {
      toast.error('Please select at least one store category');
      return;
    }
    if (!assertFulfillmentSelection()) return;
    const missingDocs = REQUIRED_DOCS.filter((d) => !documents[d.id]);
    if (missingDocs.length) {
      toast.error(`Upload required documents: ${missingDocs.map((d) => d.label).join(', ')}`);
      return;
    }

    const gstError = validateGstNumber(formData.gstNumber);
    if (gstError) {
      toast.error(gstError);
      return;
    }
    const kycError = validateKycFields(formData);
    if (kycError) {
      toast.error(kycError);
      return;
    }

    setIsSubmitting(true);
    try {
      await sellerApi.createStore(buildStoreFormPayload());
      toast.success('Store submitted for admin approval');
      setShowCreate(false);
      setFormData(INITIAL_FORM_DATA);
      setDocuments(EMPTY_DOCUMENTS);
      await refreshStores();
    } catch (error) {
      const message =
        error.response?.data?.message ||
        error.message ||
        'Failed to create store';
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const openResubmit = (store) => {
    setResubmitStoreId(store._id);
    setFormData({
      ...INITIAL_FORM_DATA,
      shopName: store.shopName || '',
      categories: Array.isArray(store.categories) && store.categories.length
        ? store.categories
        : store.category ? [store.category] : [],
      description: store.description || '',
      address: store.address || '',
      locality: store.locality || '',
      city: store.city || '',
      state: store.state || '',
      pincode: store.pincode || '',
      lat: store.location?.coordinates?.[1] ?? null,
      lng: store.location?.coordinates?.[0] ?? null,
      radius: store.serviceRadius || 5,
      aadharNumber: store.aadharNumber || '',
      panNumber: store.panNumber || '',
      gstNumber: store.gstNumber || '',
      accountHolder: store.accountHolder || '',
      accountNumber: store.accountNumber || '',
      ifsc: store.ifsc || '',
      bankName: store.bankName || '',
      customerPickup: Boolean(store.deliveryPolicy?.customerPickup),
      sellerDelivery: Boolean(
        store.deliveryPolicy?.sellerDelivery ?? store.schedulingSettings?.selfLogistics,
      ),
      platformLogistics: store.deliveryPolicy?.platformLogistics !== false,
      autoSwitchToPlatform: Boolean(store.deliveryPolicy?.autoSwitchToPlatform),
    });
    setDocuments(EMPTY_DOCUMENTS);
    setShowCreate(true);
  };

  const handleResubmitStore = async (e) => {
    e.preventDefault();
    if (!resubmitStoreId) return;
    if (!formData.categories.length) {
      toast.error('Please select at least one store category');
      return;
    }
    if (!assertFulfillmentSelection()) return;
    const missingDocs = REQUIRED_DOCS.filter((d) => !documents[d.id]);
    if (missingDocs.length) {
      toast.error(`Upload required documents: ${missingDocs.map((d) => d.label).join(', ')}`);
      return;
    }

    const gstError = validateGstNumber(formData.gstNumber);
    if (gstError) {
      toast.error(gstError);
      return;
    }
    const kycError = validateKycFields(formData);
    if (kycError) {
      toast.error(kycError);
      return;
    }

    setIsSubmitting(true);
    try {
      await sellerApi.resubmitStoreKyc(resubmitStoreId, buildStoreFormPayload());
      toast.success('Application resubmitted for admin approval');
      setShowCreate(false);
      setResubmitStoreId(null);
      setFormData(INITIAL_FORM_DATA);
      setDocuments(EMPTY_DOCUMENTS);
      await refreshStores();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to resubmit application');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openManageCategories = (store) => {
    setManageCategoriesStore(store);
    setManageCategoriesSelected(
      Array.isArray(store.categories) && store.categories.length
        ? store.categories
        : store.category ? [store.category] : [],
    );
  };

  const toggleManageCategory = (name) => {
    // Existing categories can't be unchecked here — removing one could orphan
    // catalog bundles/products already added under it.
    if ((manageCategoriesStore?.categories || []).includes(name)) return;
    setManageCategoriesSelected((prev) =>
      prev.includes(name) ? prev.filter((entry) => entry !== name) : [...prev, name],
    );
  };

  const handleSaveCategories = async () => {
    if (!manageCategoriesStore) return;
    setIsSavingCategories(true);
    try {
      await sellerApi.updateStoreCategories(manageCategoriesStore._id, manageCategoriesSelected);
      toast.success('Store categories updated');
      setManageCategoriesStore(null);
      await refreshStores();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update categories');
    } finally {
      setIsSavingCategories(false);
    }
  };

  const getStoreCategoriesLabel = (store) => {
    const labels = Array.isArray(store.categories) && store.categories.length
      ? store.categories
      : store.category
        ? [store.category]
        : [];
    return labels.join(', ');
  };

  const isApplicationApproved = (store) => {
    const status = store.applicationStatus || (store.isVerified ? 'approved' : 'pending');
    return store.isVerified === true && status === 'approved';
  };

  const getStatus = (store) =>
    store.applicationStatus || (store.isVerified ? 'approved' : 'pending');

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900">My Stores</h1>
          <p className="text-sm text-slate-500 mt-1">
            Add and manage shop locations under your admin account. Each shop is reviewed and approved separately.
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} className="flex items-center gap-2">
          <Plus className="h-4 w-4" />
          Add New Store
        </Button>
      </div>

      {stores.length === 0 ? (
        <Card className="p-8 text-center">
          <Store className="h-12 w-12 text-slate-300 mx-auto mb-4" />
          <p className="text-slate-800 font-bold text-lg">No shops yet</p>
          <p className="text-slate-500 text-sm mt-2 max-w-md mx-auto">
            Your seller admin account is ready. Add your first shop with location, category, KYC, and bank details. You can add more shops anytime from this page.
          </p>
          <Button onClick={() => setShowCreate(true)} className="mt-6 inline-flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Add your first shop
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {stores.some((store) => isApplicationApproved(store) && String(store._id) === String(activeStoreId)) && (
            <StoreCatalogImportPanel />
          )}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {stores.map((store) => {
            const status = getStatus(store);
            const badge = STATUS_BADGE[status] || STATUS_BADGE.pending;
            const isActive = String(store._id) === String(activeStoreId);

            return (
              <motion.div
                key={store._id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`rounded-2xl border bg-white p-5 shadow-sm transition-all ${
                  isActive ? 'border-primary ring-2 ring-primary/20' : 'border-slate-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-bold text-slate-900">{store.shopName}</h3>
                    {getStoreCategoriesLabel(store) && (
                      <p className="text-[11px] font-semibold text-primary mt-1">
                        {getStoreCategoriesLabel(store)}
                      </p>
                    )}
                    <p className="text-xs font-semibold text-amber-600 mt-1">
                      ★ {Number(store.avgRating || 0).toFixed(1)}/5
                      {Number(store.reviewCount || 0) > 0
                        ? ` · ${store.reviewCount} review${Number(store.reviewCount) === 1 ? '' : 's'}`
                        : ' · No reviews yet'}
                    </p>
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                      <MapPin className="h-3 w-3" />
                      {store.address || store.city || 'Location not set'}
                    </p>
                  </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full border ${badge.className}`}>
                    {badge.label}
                  </span>
                  {isApplicationApproved(store) && (
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full border ${
                        store.isOpen !== false
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                          : 'bg-rose-50 text-rose-700 border-rose-100'
                      }`}
                    >
                      {store.isOpen !== false ? 'Open' : 'Off'}
                    </span>
                  )}
                </div>
                </div>

                <div className="flex flex-wrap gap-2 mt-4">
                  {!isActive && status === 'approved' && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isSwitching}
                      onClick={() => switchStore(store._id)}
                    >
                      Switch to this store
                    </Button>
                  )}
                  {isActive && (
                    <span className="text-xs font-bold text-primary flex items-center gap-1">
                      <CheckCircle className="h-3.5 w-3.5" /> Active store
                    </span>
                  )}
                  {isApplicationApproved(store) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleToggleActive(store._id)}
                    >
                      {store.isOpen !== false ? 'Close store' : 'Open store'}
                    </Button>
                  )}
                  {isApplicationApproved(store) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openManageCategories(store)}
                    >
                      Add categories
                    </Button>
                  )}
                  {!isApplicationApproved(store) && status === 'pending' && (
                    <span className="text-xs text-amber-600 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> Awaiting admin approval
                    </span>
                  )}
                  {!isApplicationApproved(store) && status === 'rejected' && (
                    <div className="flex flex-col gap-2 w-full">
                      <span className="text-xs text-rose-600 flex items-center gap-1">
                        <XCircle className="h-3.5 w-3.5" /> {store.rejectionReason || 'Rejected'}
                      </span>
                      <Button size="sm" variant="outline" onClick={() => openResubmit(store)}>
                        Resubmit application
                      </Button>
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
        </div>
      )}

      <AnimatePresence>
        {showCreate && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4"
            data-lenis-prevent
            data-lenis-prevent-touch
            data-lenis-prevent-wheel
            onClick={() => {
              setFormData(INITIAL_FORM_DATA);
              setDocuments(EMPTY_DOCUMENTS);
              setResubmitStoreId(null);
              setShowCreate(false);
            }}
          >
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
              data-lenis-prevent
              data-lenis-prevent-touch
              data-lenis-prevent-wheel
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6 pb-4 border-b border-slate-100 shrink-0">
                <h2 className="text-xl font-black text-slate-900">
                  {resubmitStoreId ? 'Resubmit Shop Application' : 'Add New Shop'}
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  {resubmitStoreId
                    ? 'Update KYC, GST, and documents, then resubmit for admin review.'
                    : 'Each shop needs its own location, category, KYC, GST, and bank details for admin approval.'}
                </p>
              </div>
              <form
                onSubmit={resubmitStoreId ? handleResubmitStore : handleCreateStore}
                className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-8 min-h-0 custom-scrollbar-light"
                data-lenis-prevent
                data-lenis-prevent-touch
                data-lenis-prevent-wheel
              >
                {/* 1. Basic Information */}
                <div className="space-y-4">
                  <h3 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-2">1. Basic Information</h3>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1.5">Store Name <span className="text-rose-500">*</span></label>
                    <input
                      required
                      placeholder="e.g. Fresh Mart"
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm"
                      value={formData.shopName}
                      onChange={(e) => setFormData({ ...formData, shopName: e.target.value })}
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-600">Categories <span className="text-rose-500">*</span></label>
                      <span className="text-xs text-slate-400">{formData.categories.length} selected</span>
                    </div>
                    <div
                      className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pt-1 pb-2 custom-scrollbar-light bg-slate-50/50 p-3 rounded-xl border border-slate-100"
                      data-lenis-prevent
                      data-lenis-prevent-touch
                      data-lenis-prevent-wheel
                    >
                      {categoriesLoading ? (
                        <p className="text-sm text-slate-400 py-2">Loading categories...</p>
                      ) : categoryOptions.length === 0 ? (
                        <p className="text-sm text-slate-400 py-2">No categories available</p>
                      ) : (
                        categoryOptions.map((name) => {
                          const checked = formData.categories.includes(name);
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => toggleCategory(name)}
                              className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all border ${
                                checked
                                  ? 'bg-primary text-white border-primary shadow-sm'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                              }`}
                            >
                              {name}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1.5">Description</label>
                    <textarea
                      placeholder="Tell customers about your store..."
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm min-h-[80px]"
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>
                </div>

                {/* 2. Location & Fulfillment */}
                <div className="space-y-4">
                  <h3 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-2">2. Location & Fulfillment</h3>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1.5">Store Location <span className="text-rose-500">*</span></label>
                    <button
                      type="button"
                      onClick={() => setIsMapOpen(true)}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border transition-colors ${
                        formData.lat 
                          ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100/50' 
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex flex-col items-start gap-1 flex-1 min-w-0 pr-4">
                        <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
                          <MapPin className="h-4 w-4" /> 
                          {formData.lat ? 'Location Set' : 'Pick store location'}
                        </span>
                        {formData.lat ? (
                          <span className="text-xs text-emerald-700 font-medium line-clamp-1 text-left w-full">
                            {formData.address || `${formData.lat}, ${formData.lng}`}
                          </span>
                        ) : (
                          <span className="text-xs text-rose-500 font-medium">Click to drop pin on map</span>
                        )}
                      </div>
                      <div className={`p-2 rounded-lg shrink-0 ${formData.lat ? 'bg-emerald-100 text-emerald-600' : 'bg-white shadow-sm border border-slate-200 text-slate-400'}`}>
                        <Navigation className="h-4 w-4" />
                      </div>
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="p-4 bg-slate-50 border-b border-slate-200">
                      <p className="text-sm font-black text-slate-800">Delivery & Fulfillment <span className="text-rose-500">*</span></p>
                      <p className="text-xs text-slate-500 mt-1">
                        Choose how customers can receive orders from this shop. Enabled options appear at checkout.
                      </p>
                    </div>
                    <div className="p-2 space-y-1">
                      {FULFILLMENT_TOGGLES.map((toggle) => (
                        <label
                          key={toggle.key}
                          className="flex items-center gap-3 rounded-lg px-3 py-2.5 cursor-pointer hover:bg-slate-50 transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(formData[toggle.key])}
                            onChange={(e) =>
                              setFormData({ ...formData, [toggle.key]: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold text-slate-800">{toggle.label}</span>
                            <span className="block text-[11px] text-slate-500">{toggle.hint}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 3. Legal & Bank Details */}
                <div className="space-y-4">
                  <h3 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-2">3. Legal & Bank Details</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {KYC_TEXT_FIELDS.map((field) => (
                      <div key={field.id} className={field.id === 'gstNumber' ? 'sm:col-span-2' : ''}>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">
                          {field.label}
                          <span className="text-rose-500"> *</span>
                        </label>
                        <input
                          required
                          placeholder={field.placeholder}
                          maxLength={field.maxLength}
                          className="w-full px-4 py-3 rounded-xl border border-slate-200 font-mono text-sm uppercase bg-white focus:bg-slate-50 transition-colors"
                          value={formData[field.id]}
                          onChange={(e) => handleKycFieldChange(field, e.target.value, setFormData)}
                        />
                        {field.id === 'gstNumber' && (
                          <p className={`mt-1.5 text-[11px] font-medium ${
                            formData.gstNumber.length === 15 && GSTIN_REGEX.test(normalizeGstInput(formData.gstNumber))
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                          }`}>
                            {formData.gstNumber.length}/15 characters
                            {formData.gstNumber.length > 0 && formData.gstNumber.length < 15
                              ? ' — add the final checksum digit'
                              : ''}
                          </p>
                        )}
                        {field.hint && field.id !== 'gstNumber' && (
                          <p className="mt-1 text-[11px] text-slate-500">{field.hint}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4. Required Documents */}
                <div className="space-y-4">
                  <h3 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-2">4. Required Documents</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {REQUIRED_DOCS.map((doc) => (
                      <label key={doc.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition-all group">
                        <div className={`p-2 rounded-lg ${documents[doc.id] ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400 group-hover:bg-primary/10 group-hover:text-primary'}`}>
                          {documents[doc.id] ? <CheckCircle className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="block text-sm font-bold text-slate-700">{doc.label} <span className="text-rose-500">*</span></span>
                          <span className="block text-[10px] text-slate-500 truncate">
                            {documents[doc.id] ? documents[doc.id].name : 'PDF or Image'}
                          </span>
                        </div>
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          className="hidden"
                          onChange={(e) => setDocuments({ ...documents, [doc.id]: e.target.files?.[0] || null })}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Submit Actions */}
                <div className="flex flex-col-reverse sm:flex-row gap-3 pt-6 border-t border-slate-100 mt-8">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-1/3 py-3.5"
                    onClick={() => {
                      setFormData(INITIAL_FORM_DATA);
                      setDocuments(EMPTY_DOCUMENTS);
                      setResubmitStoreId(null);
                      setShowCreate(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" className="w-full sm:w-2/3 py-3.5 text-base" disabled={isSubmitting || !formData.lat}>
                    {isSubmitting ? 'Submitting...' : resubmitStoreId ? 'Resubmit for Admin Approval' : 'Submit for Admin Approval'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {manageCategoriesStore && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4"
            onClick={() => setManageCategoriesStore(null)}
          >
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              className="bg-white rounded-2xl max-w-md w-full shadow-2xl p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-lg font-black text-slate-900">Add categories</h2>
              <p className="text-xs text-slate-500 mt-1">
                {manageCategoriesStore.shopName} — existing categories stay selected and can't be removed here.
              </p>
              <div className="flex flex-wrap gap-2 mt-4 max-h-64 overflow-y-auto">
                {categoriesLoading ? (
                  <p className="text-sm text-slate-400 py-2">Loading categories...</p>
                ) : categoryOptions.length === 0 ? (
                  <p className="text-sm text-slate-400 py-2">No categories available</p>
                ) : (
                  categoryOptions.map((name) => {
                    const checked = manageCategoriesSelected.includes(name);
                    const isExisting = (manageCategoriesStore.categories || []).includes(name);
                    return (
                      <button
                        type="button"
                        key={name}
                        onClick={() => toggleManageCategory(name)}
                        disabled={isExisting}
                        className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-colors ${
                          checked
                            ? 'bg-primary text-white border-primary'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        } ${isExisting ? 'opacity-70 cursor-not-allowed' : ''}`}
                      >
                        {name}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="flex gap-3 mt-6">
                <Button
                  type="button"
                  variant="outline"
                  className="w-1/2"
                  onClick={() => setManageCategoriesStore(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="w-1/2"
                  disabled={isSavingCategories}
                  onClick={handleSaveCategories}
                >
                  {isSavingCategories ? 'Saving...' : 'Save'}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          initialLocation={
            formData.lat ? { lat: formData.lat, lng: formData.lng } : null
          }
          initialRadius={formData.radius}
        />
      )}
    </div>
  );
};

export default MyStores;
