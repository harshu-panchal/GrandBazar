import React, { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@shared/components/ui/Modal";
import Button from "@shared/components/ui/Button";
import { useToast } from "@shared/components/ui/Toast";
import {
  HiOutlineGift,
  HiOutlineUsers,
  HiOutlineTicket,
  HiOutlineArrowLeft,
  HiOutlineInformationCircle,
  HiOutlineChevronDown,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { adminApi } from "../../services/adminApi";
import {
  REWARD_TYPE_FAMILIES,
  REWARD_SUBTYPES,
  CREDIT_TIMINGS,
  REFERRAL_CREDIT_TIMINGS,
  STATUSES,
  FUNDING_SOURCES,
  CUSTOMER_TYPES,
  resolveFamilyFromSubtype,
  getOfferConfig,
  parseCsvIds,
  joinCsvIds,
  emptyForm,
  validateFormForSubtype,
  SCOPE_FIELD_META,
} from "./offerConfig";

const SectionTitle = ({ children }) => (
  <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 border-b border-slate-100 pb-2 mb-3">
    {children}
  </h3>
);

// Multi-select dropdown for picking sellers/shops, backed by GET /admin/sellers.
// Wire format stays the existing comma-separated shopIdsText string (same
// field submitted today) — this only changes how it's edited, not what's sent.
const SellerMultiSelect = ({ value, onChange, sellers, loading, placeholder = "Select seller(s)…" }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  const selectedIds = useMemo(() => new Set((value || []).map(String)), [value]);
  const selectedSellers = useMemo(
    () => (sellers || []).filter((s) => selectedIds.has(String(s._id || s.id))),
    [sellers, selectedIds],
  );
  const filteredSellers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sellers || [];
    return (sellers || []).filter((s) =>
      (s.shopName || s.name || "").toLowerCase().includes(q),
    );
  }, [sellers, query]);

  const toggle = (rawId) => {
    const id = String(rawId);
    onChange(
      selectedIds.has(id)
        ? (value || []).filter((v) => String(v) !== id)
        : [...(value || []), id],
    );
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(inputCls, "text-left flex items-center justify-between gap-2")}
      >
        <span className={cn("truncate", selectedSellers.length ? "text-slate-900" : "text-slate-400")}>
          {selectedSellers.length
            ? `${selectedSellers.length} seller${selectedSellers.length > 1 ? "s" : ""} selected`
            : placeholder}
        </span>
        <HiOutlineChevronDown className={cn("w-4 h-4 text-slate-400 shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {selectedSellers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {selectedSellers.map((s) => {
            const sid = String(s._id || s.id);
            return (
              <span
                key={sid}
                className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 text-[11px] font-bold px-2 py-1 rounded-lg"
              >
                {s.shopName || s.name || "Unnamed Shop"}
                <button
                  type="button"
                  onClick={() => toggle(sid)}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label={`Remove ${s.shopName || s.name}`}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      {open && (
        <div
          data-lenis-prevent
          data-lenis-prevent-wheel
          data-lenis-prevent-touch
          className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 flex flex-col overflow-hidden"
        >
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sellers…"
            className="px-3 py-2.5 text-sm border-b border-slate-100 outline-none shrink-0"
          />
          <div
            data-lenis-prevent
            data-lenis-prevent-wheel
            data-lenis-prevent-touch
            className="overflow-y-auto overscroll-contain"
            style={{ overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}
          >
            {loading ? (
              <p className="px-3 py-3 text-xs text-slate-400">Loading sellers…</p>
            ) : filteredSellers.length === 0 ? (
              <p className="px-3 py-3 text-xs text-slate-400">No sellers found</p>
            ) : (
              filteredSellers.map((s) => {
                const sid = String(s._id || s.id);
                return (
                  <label
                    key={sid}
                    className="flex items-center gap-2.5 px-3 py-2.5 text-sm hover:bg-slate-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(sid)}
                      onChange={() => toggle(sid)}
                      className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500/30"
                    />
                    <span className="truncate">{s.shopName || s.name}</span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const inputCls =
  "w-full px-4 py-2.5 bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/30";

// "YYYY-MM-DDTHH:mm" in local time, for datetime-local `min` attributes.
const localDatetimeNow = () => {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const CampaignWizardModal = ({ open, editing, onClose, onSaved }) => {
  const { showToast } = useToast();
  const [form, setForm] = useState(emptyForm());
  const [wizardStep, setWizardStep] = useState(1); // 1=family, 2=subtype, 3=configure
  const [selectedFamily, setSelectedFamily] = useState("");
  const [saving, setSaving] = useState(false);
  const [sellerOptions, setSellerOptions] = useState([]);
  const [sellersLoading, setSellersLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSellersLoading(true);

    const extractSellers = (res) => {
      const raw = res?.data;
      const list = Array.isArray(raw?.results)
        ? raw.results
        : Array.isArray(raw?.result)
        ? raw.result
        : Array.isArray(raw?.items)
        ? raw.items
        : Array.isArray(raw?.data)
        ? raw.data
        : Array.isArray(raw)
        ? raw
        : [];
      return list;
    };

    adminApi
      .getSellers()
      .then((res) => {
        const list = extractSellers(res);
        if (list.length > 0) {
          setSellerOptions(list);
        } else {
          return adminApi.getActiveSellers({ limit: 200 }).then((activeRes) => {
            setSellerOptions(extractSellers(activeRes));
          });
        }
      })
      .catch((err) => {
        console.error("Failed to load sellers via getSellers, trying fallback:", err);
        adminApi
          .getActiveSellers({ limit: 200 })
          .then((activeRes) => setSellerOptions(extractSellers(activeRes)))
          .catch(() => setSellerOptions([]));
      })
      .finally(() => setSellersLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      const rules = editing.rules || {};
      const subtype = editing.rewardConfig?.rewardSubtype || "";
      setSelectedFamily(resolveFamilyFromSubtype(subtype));
      setWizardStep(3);
      setForm({
        ...emptyForm(),
        ...editing,
        startAt: editing.startAt?.substring(0, 16) || "",
        endAt: editing.endAt?.substring(0, 16) || "",
        budgetLimit: editing.budgetLimit ?? "",
        dailyLimit: editing.dailyLimit ?? "",
        monthlyLimit: editing.monthlyLimit ?? "",
        rules: {
          ...emptyForm().rules,
          ...rules,
          maxRewardPerCustomer: rules.maxRewardPerCustomer ?? "",
          maxRewardsPerDay: rules.maxRewardsPerDay ?? "",
          milestoneOrderCount: rules.milestoneOrderCount ?? "",
          milestoneSpendAmount: rules.milestoneSpendAmount ?? "",
          newShopMaxAgeDays: rules.newShopMaxAgeDays ?? 30,
          productIdsText: joinCsvIds(rules.productIds),
          categoryIdsText: joinCsvIds(rules.categoryIds),
          brandIdsText: joinCsvIds(rules.brandIds),
          shopIdsText: joinCsvIds(rules.shopIds),
          cityIdsText: joinCsvIds(rules.cityIds),
        },
        rewardConfig: {
          ...emptyForm().rewardConfig,
          ...(editing.rewardConfig || {}),
          linkedCouponId: editing.rewardConfig?.linkedCouponId || "",
          refereeValue: editing.rewardConfig?.refereeValue ?? "",
        },
        redemptionRules: {
          ...emptyForm().redemptionRules,
          ...(editing.redemptionRules || {}),
          maxWalletAmount: editing.redemptionRules?.maxWalletAmount ?? "",
        },
        sharedFunding: editing.sharedFunding || emptyForm().sharedFunding,
      });
    } else {
      setForm(emptyForm());
      setSelectedFamily("");
      setWizardStep(1);
    }
  }, [open, editing]);

  const selectFamily = (familyId) => {
    setSelectedFamily(familyId);
    setForm((prev) => ({
      ...prev,
      rewardConfig: { ...prev.rewardConfig, rewardSubtype: "" },
    }));
    setWizardStep(2);
  };

  const selectSubtype = (subtypeMeta) => {
    const config = getOfferConfig(subtypeMeta.value);
    const nextRules = { ...form.rules };
    if (subtypeMeta.value === "first_purchase") nextRules.customerType = "new";
    else if (subtypeMeta.value === "repeat_purchase") nextRules.customerType = "existing";
    else nextRules.customerType = "all";

    setForm({
      ...form,
      campaignType: subtypeMeta.campaignType,
      rules: nextRules,
      rewardConfig: {
        ...form.rewardConfig,
        rewardSubtype: subtypeMeta.value,
        value: config.hideValue ? 0 : form.rewardConfig.value,
        valueType:
          subtypeMeta.value === "flat_coupon" || subtypeMeta.value === "free_delivery"
            ? "fixed"
            : form.rewardConfig.valueType || "percent",
      },
    });
    setWizardStep(3);
  };

  const familySubtypes = useMemo(
    () => REWARD_SUBTYPES.filter((s) => s.family === selectedFamily),
    [selectedFamily],
  );

  const selectedSubtypeMeta = useMemo(
    () => REWARD_SUBTYPES.find((s) => s.value === form.rewardConfig.rewardSubtype),
    [form.rewardConfig.rewardSubtype],
  );

  const offerConfig = useMemo(
    () => getOfferConfig(form.rewardConfig.rewardSubtype),
    [form.rewardConfig.rewardSubtype],
  );

  const setRewardConfig = (patch) => setForm((f) => ({ ...f, rewardConfig: { ...f.rewardConfig, ...patch } }));
  const setRules = (patch) => setForm((f) => ({ ...f, rules: { ...f.rules, ...patch } }));
  const setRedemption = (patch) => setForm((f) => ({ ...f, redemptionRules: { ...f.redemptionRules, ...patch } }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const error = validateFormForSubtype(form);
    if (error) {
      showToast(error, "error");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        budgetLimit: form.budgetLimit !== "" ? Number(form.budgetLimit) : null,
        dailyLimit: form.dailyLimit !== "" ? Number(form.dailyLimit) : null,
        monthlyLimit: form.monthlyLimit !== "" ? Number(form.monthlyLimit) : null,
        priority: Number(form.priority) || 100,
        rules: {
          customerType: form.rules.customerType,
          minPurchase: Number(form.rules.minPurchase) || 0,
          maxRewardPerCustomer: form.rules.maxRewardPerCustomer
            ? Number(form.rules.maxRewardPerCustomer)
            : null,
          maxRewardsPerDay: form.rules.maxRewardsPerDay
            ? Number(form.rules.maxRewardsPerDay)
            : null,
          milestoneOrderCount: form.rules.milestoneOrderCount
            ? Number(form.rules.milestoneOrderCount)
            : null,
          milestoneSpendAmount: form.rules.milestoneSpendAmount
            ? Number(form.rules.milestoneSpendAmount)
            : null,
          newShopMaxAgeDays: form.rules.newShopMaxAgeDays
            ? Number(form.rules.newShopMaxAgeDays)
            : null,
          productIds: parseCsvIds(form.rules.productIdsText),
          categoryIds: parseCsvIds(form.rules.categoryIdsText),
          brandIds: parseCsvIds(form.rules.brandIdsText),
          shopIds: parseCsvIds(form.rules.shopIdsText),
          cityIds: parseCsvIds(form.rules.cityIdsText),
        },
        rewardConfig: {
          ...form.rewardConfig,
          value: Number(form.rewardConfig.value) || 0,
          maxRewardAmount: form.rewardConfig.maxRewardAmount
            ? Number(form.rewardConfig.maxRewardAmount)
            : null,
          validityDays: Number(form.rewardConfig.validityDays) || 30,
          delayedDays: Number(form.rewardConfig.delayedDays) || 0,
          linkedCouponId: form.rewardConfig.linkedCouponId || null,
          festivalName: form.rewardConfig.festivalName || "",
          refereeValue:
            form.rewardConfig.refereeValue !== "" && form.rewardConfig.refereeValue != null
              ? Number(form.rewardConfig.refereeValue)
              : null,
          usageLimit: form.rewardConfig.usageLimit ? Number(form.rewardConfig.usageLimit) : null,
          perUserLimit: form.rewardConfig.perUserLimit ? Number(form.rewardConfig.perUserLimit) : null,
          couponCodePrefix: form.rewardConfig.couponCodePrefix || "",
        },
        redemptionRules: {
          minOrderAmount: Number(form.redemptionRules?.minOrderAmount) || 0,
          maxWalletPercent: Number(form.redemptionRules?.maxWalletPercent) || 100,
          maxWalletAmount: form.redemptionRules?.maxWalletAmount !== ""
            ? Number(form.redemptionRules.maxWalletAmount)
            : null,
          allowWithCoupon: form.redemptionRules?.allowWithCoupon !== false,
        },
      };

      if (editing) {
        await adminApi.updateRewardCampaign(editing._id, payload);
        showToast("Campaign updated successfully", "success");
      } else {
        await adminApi.createRewardCampaign(payload);
        showToast("Campaign created successfully", "success");
      }
      onSaved();
    } catch (err) {
      showToast(err.response?.data?.message || "Save failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const scopeMeta = SCOPE_FIELD_META[offerConfig.scopeField];
  const nowLocalDatetime = localDatetimeNow();

  return (
    <Modal isOpen={open} onClose={onClose} title={editing ? "Edit Campaign" : "Create Reward Campaign"} size="lg">
      <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
        {!editing && (
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-widest">
            {[
              { n: 1, label: "Reward Type" },
              { n: 2, label: "Specific Offer" },
              { n: 3, label: "Configure" },
            ].map((s, idx) => (
              <div key={s.n} className="flex items-center gap-2">
                {idx > 0 && <div className="h-px w-6 bg-slate-200" />}
                <span
                  className={cn(
                    "px-2.5 py-1 rounded-full",
                    wizardStep === s.n
                      ? "bg-slate-900 text-white"
                      : wizardStep > s.n
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-100 text-slate-400",
                  )}
                >
                  {s.n}. {s.label}
                </span>
              </div>
            ))}
          </div>
        )}

        {wizardStep === 1 && (
          <div className="space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Select Reward Type</h3>
              <p className="text-sm text-slate-500 mt-1">Choose Cashback & Rewards, Coupons, or Referral first.</p>
            </div>
            <div className="grid grid-cols-1 gap-3">
              {REWARD_TYPE_FAMILIES.map((family) => {
                const Icon = family.icon === "ticket" ? HiOutlineTicket : family.icon === "users" ? HiOutlineUsers : HiOutlineGift;
                return (
                  <button
                    key={family.id}
                    type="button"
                    onClick={() => selectFamily(family.id)}
                    className="text-left p-4 rounded-2xl border-2 border-slate-100 hover:border-slate-900 hover:bg-slate-50 transition-all"
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-bold text-slate-900">{family.label}</p>
                        <p className="text-xs text-slate-500 mt-1">{family.desc}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {wizardStep === 2 && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setWizardStep(1)}
              className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              <HiOutlineArrowLeft className="w-4 h-4" /> Change reward type
            </button>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {REWARD_TYPE_FAMILIES.find((f) => f.id === selectedFamily)?.label || "Choose offer"}
              </h3>
              <p className="text-sm text-slate-500 mt-1">Pick the specific offer. Configuration options appear next.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {familySubtypes.map((sub) => (
                <button
                  key={sub.value}
                  type="button"
                  onClick={() => selectSubtype(sub)}
                  className="text-left p-4 rounded-2xl border-2 border-slate-100 hover:border-emerald-500 hover:bg-emerald-50/40 transition-all"
                >
                  <p className="font-bold text-sm text-slate-900">{sub.label}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400 mt-1">{sub.campaignType}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {wizardStep === 3 && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {!editing && (
              <button
                type="button"
                onClick={() => setWizardStep(2)}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
              >
                <HiOutlineArrowLeft className="w-4 h-4" /> Change offer type
              </button>
            )}

            <div className="rounded-2xl bg-slate-900 text-white p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-300">Selected type</p>
              <p className="text-lg font-bold mt-1">{selectedSubtypeMeta?.label || form.rewardConfig.rewardSubtype}</p>
              {offerConfig.helpText && (
                <p className="text-xs text-slate-300 mt-2 flex items-start gap-1.5">
                  <HiOutlineInformationCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  {offerConfig.helpText}
                </p>
              )}
            </div>

            <SectionTitle>Basic Information</SectionTitle>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-slate-500 mb-1 block">Campaign Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputCls}
                  placeholder="e.g. Summer 5% Cashback"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-slate-500 mb-1 block">Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={cn(inputCls, "min-h-[72px]")}
                  placeholder="Internal notes and customer-facing description"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Funding Source</label>
                <select value={form.fundingSource} onChange={(e) => setForm({ ...form, fundingSource: e.target.value })} className={inputCls}>
                  {FUNDING_SOURCES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Processing Order (lower runs first)</label>
                <input
                  type="number"
                  min="1"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value })}
                  className={inputCls}
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Only affects the order campaigns are evaluated in — every eligible campaign still stacks on an order, this does not make one campaign "win" over another.
                </p>
              </div>
            </div>

            {(form.fundingSource === "seller" || form.fundingSource === "shared") &&
              (offerConfig.scopeField !== "shop" || form.fundingSource === "shared") && (
              <>
                <SectionTitle>Funding Scope</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {offerConfig.scopeField !== "shop" && (
                    <div className={form.fundingSource === "shared" ? "" : "md:col-span-2"}>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">
                        {form.fundingSource === "seller"
                          ? "Seller(s) funding this campaign *"
                          : "Seller(s) sharing this cost *"}
                      </label>
                      <SellerMultiSelect
                        value={parseCsvIds(form.rules.shopIdsText)}
                        onChange={(ids) => setRules({ shopIdsText: joinCsvIds(ids) })}
                        sellers={sellerOptions}
                        loading={sellersLoading}
                        placeholder="Select seller(s)…"
                      />
                      <p className="text-[11px] text-slate-400 mt-1">
                        Only orders from the selected seller(s) will be eligible for this campaign.
                      </p>
                    </div>
                  )}
                  {form.fundingSource === "shared" && (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Platform share (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={form.sharedFunding.platformPercent}
                          onChange={(e) => {
                            const platformPercent = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            setForm((f) => ({
                              ...f,
                              sharedFunding: { platformPercent, sellerPercent: 100 - platformPercent },
                            }));
                          }}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Seller share (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={form.sharedFunding.sellerPercent}
                          onChange={(e) => {
                            const sellerPercent = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            setForm((f) => ({
                              ...f,
                              sharedFunding: { sellerPercent, platformPercent: 100 - sellerPercent },
                            }));
                          }}
                          className={inputCls}
                        />
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            <SectionTitle>Schedule</SectionTitle>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Start Date & Time *</label>
                <input
                  type="datetime-local"
                  required
                  min={editing ? undefined : nowLocalDatetime}
                  value={form.startAt}
                  onChange={(e) => setForm({ ...form, startAt: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">End Date & Time *</label>
                <input
                  type="datetime-local"
                  required
                  min={form.startAt || nowLocalDatetime}
                  value={form.endAt}
                  onChange={(e) => setForm({ ...form, endAt: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            {/* ── Offer Configuration — differs per group ───────────────── */}
            {(offerConfig.group === "cashback" || offerConfig.group === "milestone" || offerConfig.group === "birthday") && (
              <>
                <SectionTitle>
                  {offerConfig.group === "milestone" ? "Milestone Configuration" : offerConfig.group === "birthday" ? "Birthday Reward" : "Reward Configuration"}
                </SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Value Type</label>
                    <select value={form.rewardConfig.valueType} onChange={(e) => setRewardConfig({ valueType: e.target.value })} className={inputCls}>
                      <option value="percent">Percentage (%)</option>
                      <option value="fixed">Fixed Amount (₹)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Reward Value</label>
                    <input
                      type="number"
                      min="0"
                      value={form.rewardConfig.value}
                      onChange={(e) => setRewardConfig({ value: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  {form.rewardConfig.valueType !== "fixed" && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Max Reward Cap (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={form.rewardConfig.maxRewardAmount ?? ""}
                        onChange={(e) => setRewardConfig({ maxRewardAmount: e.target.value === "" ? "" : Number(e.target.value) })}
                        className={inputCls}
                        placeholder="No cap"
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Validity (days)</label>
                    <input
                      type="number"
                      min="1"
                      value={form.rewardConfig.validityDays}
                      onChange={(e) => setRewardConfig({ validityDays: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  {offerConfig.group !== "birthday" && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Credit Timing</label>
                      <select value={form.rewardConfig.creditTiming} onChange={(e) => setRewardConfig({ creditTiming: e.target.value })} className={inputCls}>
                        {CREDIT_TIMINGS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {offerConfig.group !== "birthday" && form.rewardConfig.creditTiming === "delayed_days" && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Delay (days)</label>
                      <input
                        type="number"
                        min="1"
                        value={form.rewardConfig.delayedDays}
                        onChange={(e) => setRewardConfig({ delayedDays: e.target.value })}
                        className={inputCls}
                        placeholder="e.g. 7"
                      />
                    </div>
                  )}
                  {offerConfig.requiresFestivalName && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Festival Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Diwali, Holi, Eid…"
                        value={form.rewardConfig.festivalName || ""}
                        onChange={(e) => setRewardConfig({ festivalName: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                  )}
                  {offerConfig.requiresShopAge && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">New Shop Max Age (days) *</label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={form.rules.newShopMaxAgeDays}
                        onChange={(e) => setRules({ newShopMaxAgeDays: e.target.value })}
                        className={inputCls}
                        placeholder="e.g. 30"
                      />
                    </div>
                  )}
                  {offerConfig.group === "milestone" && (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Milestone Order Count</label>
                        <input
                          type="number"
                          min="0"
                          value={form.rules.milestoneOrderCount}
                          onChange={(e) => setRules({ milestoneOrderCount: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. 5th order"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Milestone Spend (₹)</label>
                        <input
                          type="number"
                          min="0"
                          value={form.rules.milestoneSpendAmount}
                          onChange={(e) => setRules({ milestoneSpendAmount: e.target.value })}
                          className={inputCls}
                          placeholder="Lifetime spend threshold"
                        />
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {offerConfig.group === "coupon" && (
              <>
                <SectionTitle>Coupon Configuration</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {!offerConfig.hideValue && (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Discount Type</label>
                        <select value={form.rewardConfig.valueType} onChange={(e) => setRewardConfig({ valueType: e.target.value })} className={inputCls}>
                          <option value="percent">Percentage (%)</option>
                          <option value="fixed">Fixed Amount (₹)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-1 block">Discount Value *</label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={form.rewardConfig.value}
                          onChange={(e) => setRewardConfig({ value: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      {!offerConfig.hideMaxCap && (
                        <div>
                          <label className="text-xs font-bold text-slate-500 mb-1 block">Max Discount Cap (₹)</label>
                          <input
                            type="number"
                            min="0"
                            value={form.rewardConfig.maxRewardAmount}
                            onChange={(e) => setRewardConfig({ maxRewardAmount: Number(e.target.value) })}
                            className={inputCls}
                          />
                        </div>
                      )}
                    </>
                  )}
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Min Order Value (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.redemptionRules?.minOrderAmount ?? ""}
                      onChange={(e) => setRedemption({ minOrderAmount: e.target.value })}
                      className={inputCls}
                      placeholder="No minimum"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Validity (days)</label>
                    <input
                      type="number"
                      min="1"
                      value={form.rewardConfig.validityDays}
                      onChange={(e) => setRewardConfig({ validityDays: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Total Usage Limit</label>
                    <input
                      type="number"
                      min="1"
                      value={form.rewardConfig.usageLimit ?? 1}
                      onChange={(e) => setRewardConfig({ usageLimit: e.target.value })}
                      className={inputCls}
                      placeholder="1"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Per-Customer Limit</label>
                    <input
                      type="number"
                      min="1"
                      value={form.rewardConfig.perUserLimit ?? 1}
                      onChange={(e) => setRewardConfig({ perUserLimit: e.target.value })}
                      className={inputCls}
                      placeholder="1"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Coupon Code Prefix</label>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="RV"
                      value={form.rewardConfig.couponCodePrefix || ""}
                      onChange={(e) => setRewardConfig({ couponCodePrefix: e.target.value.toUpperCase() })}
                      className={inputCls}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Linked Coupon ID (optional)</label>
                    <input
                      type="text"
                      placeholder="Leave blank to auto-issue a personal coupon"
                      value={form.rewardConfig.linkedCouponId || ""}
                      onChange={(e) => setRewardConfig({ linkedCouponId: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </div>
              </>
            )}

            {offerConfig.group === "referral" && (
              <>
                <SectionTitle>Referral Reward Configuration</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Referrer Reward (₹) *</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={form.rewardConfig.value}
                      onChange={(e) => setRewardConfig({ value: Number(e.target.value), valueType: "fixed" })}
                      className={inputCls}
                      placeholder="Amount paid to the person who referred"
                    />
                  </div>
                  {offerConfig.showRefereeValue && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Referee Reward (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={form.rewardConfig.refereeValue}
                        onChange={(e) => setRewardConfig({ refereeValue: e.target.value })}
                        className={inputCls}
                        placeholder="Defaults to referrer reward if left blank"
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Validity (days)</label>
                    <input
                      type="number"
                      min="1"
                      value={form.rewardConfig.validityDays}
                      onChange={(e) => setRewardConfig({ validityDays: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Credit Timing</label>
                    <select value={form.rewardConfig.creditTiming} onChange={(e) => setRewardConfig({ creditTiming: e.target.value })} className={inputCls}>
                      {REFERRAL_CREDIT_TIMINGS.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            {offerConfig.showRedemption && (
              <>
                <SectionTitle>Redemption Rules</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Min order to redeem wallet (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.redemptionRules?.minOrderAmount ?? ""}
                      onChange={(e) => setRedemption({ minOrderAmount: e.target.value })}
                      className={inputCls}
                      placeholder="No minimum"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Max wallet % of order</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={form.redemptionRules?.maxWalletPercent ?? 100}
                      onChange={(e) => setRedemption({ maxWalletPercent: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Max wallet amount / order (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.redemptionRules?.maxWalletAmount ?? ""}
                      onChange={(e) => setRedemption({ maxWalletAmount: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-6">
                    <input
                      id="allowWithCoupon"
                      type="checkbox"
                      checked={form.redemptionRules?.allowWithCoupon !== false}
                      onChange={(e) => setRedemption({ allowWithCoupon: e.target.checked })}
                    />
                    <label htmlFor="allowWithCoupon" className="text-xs font-bold text-slate-600">
                      Allow wallet with coupon
                    </label>
                  </div>
                </div>
              </>
            )}

            {offerConfig.showEligibility && (
              <>
                <SectionTitle>Eligibility Rules</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Customer Type</label>
                    <select value={form.rules.customerType} onChange={(e) => setRules({ customerType: e.target.value })} className={inputCls}>
                      {CUSTOMER_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {offerConfig.group !== "coupon" && (
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">Min Purchase (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={form.rules.minPurchase}
                        onChange={(e) => setRules({ minPurchase: e.target.value })}
                        className={inputCls}
                        placeholder="No minimum"
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Max Rewards per Customer</label>
                    <input
                      type="number"
                      min="0"
                      value={form.rules.maxRewardPerCustomer}
                      onChange={(e) => setRules({ maxRewardPerCustomer: e.target.value })}
                      className={inputCls}
                      placeholder="Unlimited"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Max Rewards per Day (per customer)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.rules.maxRewardsPerDay}
                      onChange={(e) => setRules({ maxRewardsPerDay: e.target.value })}
                      className={inputCls}
                      placeholder="Unlimited"
                    />
                  </div>
                </div>
              </>
            )}

            {scopeMeta && (
              <>
                <SectionTitle>Scope Filters</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">{scopeMeta.label} *</label>
                    {offerConfig.scopeField === "shop" ? (
                      <SellerMultiSelect
                        value={parseCsvIds(form.rules.shopIdsText)}
                        onChange={(ids) => setRules({ shopIdsText: joinCsvIds(ids) })}
                        sellers={sellerOptions}
                        loading={sellersLoading}
                        placeholder="Select shop(s)…"
                      />
                    ) : (
                      <>
                        <input
                          required
                          value={form.rules[scopeMeta.key]}
                          onChange={(e) => setRules({ [scopeMeta.key]: e.target.value })}
                          className={inputCls}
                          placeholder={scopeMeta.placeholder}
                        />
                        {(offerConfig.scopeField === "product" || offerConfig.scopeField === "category") && (
                          <p className="text-[11px] text-slate-400 mt-1">
                            Paste the product/category's internal ID (the 24-character code from its admin page URL) — not its name.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">City filters (optional)</label>
                    <input
                      value={form.rules.cityIdsText}
                      onChange={(e) => setRules({ cityIdsText: e.target.value })}
                      className={inputCls}
                      placeholder="e.g. Indore, Bhopal"
                    />
                  </div>
                </div>
              </>
            )}

            {!offerConfig.hideBudget && (
              <>
                <SectionTitle>Budget & Limits</SectionTitle>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Total Budget (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.budgetLimit}
                      onChange={(e) => setForm({ ...form, budgetLimit: e.target.value })}
                      className={inputCls}
                      placeholder="No limit"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Daily Limit (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.dailyLimit}
                      onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-1 block">Monthly Limit (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={form.monthlyLimit}
                      onChange={(e) => setForm({ ...form, monthlyLimit: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Campaign"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};

export default CampaignWizardModal;
