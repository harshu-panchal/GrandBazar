import axiosInstance from '@core/api/axios';
import { unwrapList } from '@shared/utils/apiResponse';

export { unwrapList };

export const adminApi = {
    login: (data) => axiosInstance.post('/admin/login', data),
    signup: (data) => axiosInstance.post('/admin/signup', data),
    getStats: () => axiosInstance.get('/admin/stats'),
    getDashboardOverview: (params) => axiosInstance.get('/admin/dashboard', { params }),
    getUsers: (params) => axiosInstance.get('/admin/users', { params }),
    getUserById: (id) => axiosInstance.get(`/admin/users/${id}`),
    updateUser: (id, data) => axiosInstance.put(`/admin/users/${id}`, data),
    updateUserStatus: (id, data) => axiosInstance.patch(`/admin/users/${id}/status`, data),
    sendCustomerNotification: (id, data) => axiosInstance.post(`/admin/users/${id}/notify`, data),
    getActiveSellers: (params) => axiosInstance.get('/admin/sellers/active', { params }),
    getSellerOwners: () => axiosInstance.get('/admin/sellers/owners'),
    getActiveSellerById: (id) => axiosInstance.get(`/admin/sellers/active/${id}`),
    getSellerLocations: (params) => axiosInstance.get('/admin/sellers/locations', { params }),
    getPendingSellers: (params) => axiosInstance.get('/admin/sellers/pending', { params }),
    createVendorAccount: (data) => axiosInstance.post('/admin/sellers/create', data),
    updateSellerStoreSetup: (id, data) => axiosInstance.put(`/admin/sellers/${id}/store-setup`, data),
    getSellerStorefrontLayout: (id) => axiosInstance.get(`/admin/sellers/${id}/storefront-layout`),
    saveSellerStorefrontLayoutDraft: (id, sections) =>
        axiosInstance.put(`/admin/sellers/${id}/storefront-layout/draft`, { sections }),
    publishSellerStorefrontLayout: (id, sections) =>
        axiosInstance.post(`/admin/sellers/${id}/storefront-layout/publish`, { sections }),
    resendSellerCredentials: (id) => axiosInstance.post(`/admin/sellers/${id}/resend-credentials`),
    messageSeller: (id, data) => axiosInstance.post(`/admin/sellers/${id}/message`, data),
    inviteSeller: (data) => axiosInstance.post('/admin/sellers/invite', data),
    listSellerInvites: (params) => axiosInstance.get('/admin/sellers/invites', { params }),
    approveSeller: (id, data) => axiosInstance.patch(`/admin/sellers/approve/${id}`, data),
    reactivateSellerAccount: (id) => axiosInstance.patch(`/admin/sellers/approve/${id}`),
    rejectSeller: (id, data) => axiosInstance.delete(`/admin/sellers/reject/${id}`, { data }),
    getSellerBusinessModel: (id) => axiosInstance.get(`/admin/sellers/${id}/business-model`),
    updateSellerBusinessModel: (id, data) => axiosInstance.put(`/admin/sellers/${id}/business-model`, data),
    updateSellerCommission: (id, data) => axiosInstance.put(`/admin/sellers/${id}/commission`, data),
    getStoreCommission: (id) => axiosInstance.get(`/admin/stores/${id}/commission`),
    updateStoreCommission: (id, data) => axiosInstance.put(`/admin/stores/${id}/commission`, data),
    getCityCommissions: (params) => axiosInstance.get('/admin/commissions/cities', { params }),
    getCityCommissionOptions: () => axiosInstance.get('/admin/commissions/cities/options'),
    deleteCityCommission: (cityKey) => axiosInstance.delete(`/admin/commissions/cities/${encodeURIComponent(cityKey)}`),
    getCityCommission: (cityKey) => axiosInstance.get(`/admin/commissions/cities/${encodeURIComponent(cityKey)}`),
    upsertCityCommission: (cityKey, data) =>
        axiosInstance.put(`/admin/commissions/cities/${encodeURIComponent(cityKey)}`, data),

    // City-wise billing (delivery / weather / extra charges) — separate
    // from the city-commission endpoints above; both share cityKey identity.
    listCityBillingConfigs: (params) => axiosInstance.get('/admin/billing/cities', { params }),
    getCityBillingConfig: (cityKey) =>
        axiosInstance.get(`/admin/billing/cities/${encodeURIComponent(cityKey)}`),
    upsertCityBillingConfig: (cityKey, data) =>
        axiosInstance.put(`/admin/billing/cities/${encodeURIComponent(cityKey)}`, data),
    setCityBillingStatus: (cityKey, data) =>
        axiosInstance.patch(`/admin/billing/cities/${encodeURIComponent(cityKey)}/status`, data),
    deleteCityBillingConfig: (cityKey) =>
        axiosInstance.delete(`/admin/billing/cities/${encodeURIComponent(cityKey)}`),
    duplicateCityBillingConfig: (cityKey, data) =>
        axiosInstance.post(`/admin/billing/cities/${encodeURIComponent(cityKey)}/duplicate`, data),
    activateCityWeatherCharge: (cityKey, data) =>
        axiosInstance.post(`/admin/billing/cities/${encodeURIComponent(cityKey)}/weather/activate`, data),
    deactivateCityWeatherCharge: (cityKey) =>
        axiosInstance.post(`/admin/billing/cities/${encodeURIComponent(cityKey)}/weather/deactivate`),
    addCityExtraCharge: (cityKey, data) =>
        axiosInstance.post(`/admin/billing/cities/${encodeURIComponent(cityKey)}/extra-charges`, data),
    updateCityExtraCharge: (cityKey, chargeId, data) =>
        axiosInstance.put(`/admin/billing/cities/${encodeURIComponent(cityKey)}/extra-charges/${chargeId}`, data),
    deleteCityExtraCharge: (cityKey, chargeId) =>
        axiosInstance.delete(`/admin/billing/cities/${encodeURIComponent(cityKey)}/extra-charges/${chargeId}`),
    previewCityBilling: (data) => axiosInstance.post('/admin/billing/preview', data),
    getModelSwitchRequests: (params) => axiosInstance.get('/admin/sellers/model-switch-requests', { params }),
    approveModelSwitch: (id) => axiosInstance.patch(`/admin/sellers/${id}/model-switch/approve`),
    rejectModelSwitch: (id, data) => axiosInstance.patch(`/admin/sellers/${id}/model-switch/reject`, data),

    getSubscriptionPlans: () => axiosInstance.get('/admin/subscription/plans'),
    createSubscriptionPlan: (data) => axiosInstance.post('/admin/subscription/plans', data),
    updateSubscriptionPlan: (id, data) => axiosInstance.put(`/admin/subscription/plans/${id}`, data),
    deleteSubscriptionPlan: (id) => axiosInstance.delete(`/admin/subscription/plans/${id}`),
    getSubscriptionPaymentRequests: (params) => axiosInstance.get('/admin/subscription/payment-requests', { params }),
    approveSubscriptionPayment: (id) => axiosInstance.patch(`/admin/subscription/payment-requests/${id}/approve`),
    rejectSubscriptionPayment: (id, data) => axiosInstance.patch(`/admin/subscription/payment-requests/${id}/reject`, data),
    getSubscriptionPaymentSettings: () => axiosInstance.get('/admin/subscription/payment-settings'),
    updateSubscriptionPaymentSettings: (data) => axiosInstance.put('/admin/subscription/payment-settings', data),
    getSubscriptionOverview: () => axiosInstance.get('/admin/subscription/overview'),
    getSubscriptionPayments: (params) => axiosInstance.get('/admin/subscription/payments', { params }),
    getComplimentarySubscriptions: () => axiosInstance.get('/admin/subscription/complimentary'),
    assignComplimentarySubscription: (data) => axiosInstance.post('/admin/subscription/complimentary', data),
    getAdminWalletData: (params) => axiosInstance.get('/admin/wallet-data', { params }),
    getReports: () => axiosInstance.get('/admin/reports'),
    getProfile: () => axiosInstance.get('/admin/profile'),
    updateProfile: (data) => axiosInstance.put('/admin/profile', data),
    updatePassword: (data) => axiosInstance.put('/admin/profile/password', data),
    sendForgotPasswordOtp: (data) => axiosInstance.post('/admin/forgot-password/send-otp', data),
    verifyForgotPasswordOtp: (data) => axiosInstance.post('/admin/forgot-password/verify-otp', data),
    resetPassword: (data) => axiosInstance.post('/admin/forgot-password/reset', data),
    getPlatformSettings: () => axiosInstance.get('/admin/settings/platform'),
    updatePlatformSettings: (data) => axiosInstance.put('/admin/settings/platform', data),
    getDeliveryFinanceSettings: () => axiosInstance.get('/admin/settings/delivery'),
    updateDeliveryFinanceSettings: (data) => axiosInstance.put('/admin/settings/delivery', data),
    getFinanceSummary: () => axiosInstance.get('/admin/finance/summary'),
    getFinanceLedger: (params) => axiosInstance.get('/admin/finance/ledger', { params }),
    getFinancePayouts: (params) => axiosInstance.get('/admin/finance/payouts', { params }),
    getBulkSettlements: (params) => axiosInstance.get('/admin/finance/bulk-settlements', { params }),
    getEarningsBreakdown: (params) => axiosInstance.get('/admin/finance/earnings-breakdown', { params }),
    getDeliveryEarningsSummary: (params) => axiosInstance.get('/admin/finance/delivery-earnings-summary', { params }),
    getSellerEarningsSummary: (params) => axiosInstance.get('/admin/finance/seller-earnings-summary', { params }),
    getRefunds: (params) => axiosInstance.get('/admin/finance/refunds', { params }),
    getOrderRefundBreakdown: (orderId) => axiosInstance.get(`/admin/finance/orders/${orderId}/refunds`),
    getAuditLogs: (params) => axiosInstance.get('/admin/audit-logs', { params }),
    getRoleAccessAuditLogs: (params) => axiosInstance.get('/admin/roles/access-logs', { params }),
    processFinancePayouts: (data) => axiosInstance.post('/admin/finance/payouts/process', data),
    adjustPayout: (payoutId, data) => axiosInstance.post(`/admin/finance/payouts/${payoutId}/adjust`, data),
    holdSellerPayout: (orderId, data) => axiosInstance.post(`/admin/finance/orders/${orderId}/hold`, data),
    releaseSellerPayout: (orderId) => axiosInstance.post(`/admin/finance/orders/${orderId}/release`),
    exportFinanceStatement: (params) =>
        axiosInstance.get('/admin/finance/export-statement', { params, responseType: 'blob' }),
    // Accountant dashboard
    getAccountantOverview: (params) => axiosInstance.get('/admin/accountant/overview', { params }),
    getOrdersGmv: (params) => axiosInstance.get('/admin/accountant/orders-gmv', { params }),
    exportOrdersGmv: (params) =>
        axiosInstance.get('/admin/accountant/orders-gmv/export', { params, responseType: 'blob' }),
    // Expenses
    getExpenses: (params) => axiosInstance.get('/admin/expenses', { params }),
    createExpense: (data) => axiosInstance.post('/admin/expenses', data),
    updateExpense: (id, data) => axiosInstance.put(`/admin/expenses/${id}`, data),
    deleteExpense: (id) => axiosInstance.delete(`/admin/expenses/${id}`),
    exportExpensesExcel: (params) =>
        axiosInstance.get('/admin/expenses/export/excel', { params, responseType: 'blob' }),
    exportExpensesZip: (params) =>
        axiosInstance.get('/admin/expenses/export/zip', { params, responseType: 'blob' }),
    uploadMedia: (formData) =>
        axiosInstance.post('/media/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    // GST / TCS
    getGstTcsSummary: (params) => axiosInstance.get('/admin/gst-tcs/summary', { params }),
    getTaxFilingRecords: (params) => axiosInstance.get('/admin/gst-tcs/filings', { params }),
    saveTaxFilingRecord: (data) => axiosInstance.post('/admin/gst-tcs/filings', data),
    deleteTaxFilingRecord: (id) => axiosInstance.delete(`/admin/gst-tcs/filings/${id}`),
    // Audit Pack
    generateAuditPack: (params) =>
        axiosInstance.get('/admin/accountant/audit-pack', { params, responseType: 'blob' }),
    // Operations Console (Operator tiers)
    createOperationsCredit: (data) => axiosInstance.post('/admin/operations/credits', data),
    getOperationsApprovals: (params) => axiosInstance.get('/admin/operations/approvals', { params }),
    approveOperationsApproval: (id, note) => axiosInstance.patch(`/admin/operations/approvals/${id}/approve`, { note }),
    rejectOperationsApproval: (id, note) => axiosInstance.patch(`/admin/operations/approvals/${id}/reject`, { note }),
    getOperationsAuditLog: (params) => axiosInstance.get('/admin/operations/audit-log', { params }),
    getOrderTimeline: (orderId) => axiosInstance.get(`/admin/operations/orders/${orderId}/timeline`),
    verifyAdminLoginOtp: (data) => axiosInstance.post('/admin/login/verify-2fa', data),
    // Centralized settings (public GET, admin PUT)
    getSettings: () => axiosInstance.get('/settings'),
    updateSettings: (data) => axiosInstance.put('/settings', data),
    uploadSettingsImage: (formData, type = 'logo') =>
        axiosInstance.post(`/settings/upload?type=${type}`, formData),

    // Category Management
    getCategories: (params) => axiosInstance.get('/admin/categories', { params }),
    getCategoryTree: () => axiosInstance.get('/admin/categories?tree=true'),
    getSellers: (params) => axiosInstance.get('/admin/sellers', { params }),
    createCategory: (formData) => axiosInstance.post('/admin/categories', formData),
    bulkUploadCategories: (formData) => axiosInstance.post('/admin/categories/bulk-upload', formData),
    downloadCategorySample: () => axiosInstance.get('/admin/categories/bulk-upload/sample', { responseType: 'blob' }),
    updateCategory: (id, formData) => axiosInstance.put(`/admin/categories/${id}`, formData),
    bulkUpdateCategoryCharges: (payload) => axiosInstance.put('/admin/categories/bulk-charges', payload),
    deleteCategory: (id) => axiosInstance.delete(`/admin/categories/${id}`),
    getParentUnits: () => axiosInstance.get('/admin/categories?flat=true'),

    // Product Management
    getProducts: (params) => axiosInstance.get('/products', { params }),
    getProductModerationList: (params) => axiosInstance.get('/products/moderation', { params }),
    approveProductModeration: (id, data = {}) => axiosInstance.patch(`/products/moderation/${id}/approve`, data),
    rejectProductModeration: (id, data = {}) => axiosInstance.patch(`/products/moderation/${id}/reject`, data),
    createProduct: (formData) => axiosInstance.post('/products', formData),
    updateProduct: (id, formData) => axiosInstance.put(`/products/${id}`, formData),
    bulkUpdateProducts: (payload) => axiosInstance.patch('/products/admin/bulk-update', payload),
    getProductById: (id) => axiosInstance.get(`/products/${id}`),
    deleteProduct: (id) => axiosInstance.delete(`/products/${id}`),
    getProductAddonMappings: (id) => axiosInstance.get(`/products/${id}/addon-mappings`),
    getSuggestedAddons: (id) => axiosInstance.get(`/products/${id}/suggested-addons`),

    // Catalog Management
    getCatalogProducts: (params) => axiosInstance.get('/catalog', { params }),
    getCatalogProductById: (id) => axiosInstance.get(`/catalog/${id}`),
    createCatalogProduct: (formData) => axiosInstance.post('/catalog', formData),
    createCatalogProductsBulk: (data) => axiosInstance.post('/catalog/bulk', data),
    bulkUploadCatalogProducts: (formData) => axiosInstance.post('/catalog/bulk-upload', formData),
    downloadCatalogSample: () => axiosInstance.get('/catalog/bulk-upload/sample', { responseType: 'blob' }),
    updateCatalogProduct: (id, formData) => axiosInstance.put(`/catalog/${id}`, formData),
    bulkUpdateCatalogCommission: (payload) => axiosInstance.put('/catalog/bulk-commission', payload),
    deleteCatalogProduct: (id) => axiosInstance.delete(`/catalog/${id}`),

    getCatalogBundles: (params) => axiosInstance.get('/catalog/bundles', { params }),
    getCatalogBundleById: (id) => axiosInstance.get(`/catalog/bundles/${id}`),
    createCatalogBundle: (data) => axiosInstance.post('/catalog/bundles', data),
    updateCatalogBundle: (id, data) => axiosInstance.put(`/catalog/bundles/${id}`, data),
    deleteCatalogBundle: (id) => axiosInstance.delete(`/catalog/bundles/${id}`),

    // On behalf of a seller: assign catalog products/bundles directly into their store
    getCatalogProductsForStore: (storeId, params) =>
        axiosInstance.get('/catalog', { params: { ...params, forStoreId: storeId } }),
    claimCatalogProductForStore: (storeId, data) =>
        axiosInstance.post('/catalog/claim', { ...data, storeId }),
    bulkClaimCatalogProductsForStore: (storeId, products) =>
        axiosInstance.post('/catalog/claim-bulk', { storeId, products }),
    getAvailableCatalogBundlesForStore: (storeId) =>
        axiosInstance.get('/catalog/bundles/available', { params: { storeId } }),
    importCatalogBundlesForStore: (storeId, bundleIds) =>
        axiosInstance.post('/catalog/bundles/import', { storeId, bundleIds }),

    getOrders: (params) => axiosInstance.get('/orders/seller-orders', { params }),
    getOrderDetails: (orderId) => axiosInstance.get(`/orders/details/${orderId}`),
    getOrderRoute: (orderId, params) => axiosInstance.get(`/orders/workflow/${orderId}/route`, { params }),
    getOrderReviews: (orderId, params) => axiosInstance.get(`/reviews/order/${orderId}`, { params }),
    updateOrderStatus: (orderId, data) => axiosInstance.put(`/orders/status/${orderId}`, data),
    revealOrderAddress: (orderId, reason) =>
        axiosInstance.post(`/orders/${orderId}/reveal-address`, { reason }),
    maskOrderAddress: (orderId, reason) =>
        axiosInstance.post(`/orders/${orderId}/mask-address`, { reason }),
    getOrderReassignCandidates: (orderId) =>
        axiosInstance.get(`/orders/${orderId}/reassign-candidates`),
    reassignOrderStore: (orderId, data) =>
        axiosInstance.put(`/orders/${orderId}/reassign-store`, data),
    approveOrderCancellationRequest: (orderId, data = {}) =>
        axiosInstance.put(`/orders/cancel/${orderId}/approve`, data),
    rejectOrderCancellationRequest: (orderId, data = {}) =>
        axiosInstance.put(`/orders/cancel/${orderId}/reject`, data),
    partialCancelOrder: (orderId, data) => axiosInstance.put(`/orders/${orderId}/partial-cancel`, data),
    // Operator call logging (BRD §4.3/§4.9)
    initiateOrderCall: (orderId, data) => axiosInstance.post(`/orders/${orderId}/calls/initiate`, data),
    logOrderCall: (orderId, data) => axiosInstance.post(`/orders/${orderId}/calls`, data),
    getOrderCalls: (orderId) => axiosInstance.get(`/orders/${orderId}/calls`),
    addOrderNote: (orderId, note) => axiosInstance.post(`/orders/${orderId}/notes`, { note }),
    escalateOrder: (orderId, note) => axiosInstance.post(`/orders/${orderId}/escalate`, { note }),
    correctOrderTime: (orderId, data) => axiosInstance.put(`/orders/${orderId}/correct-time`, data),
    getChecklist: (date) => axiosInstance.get('/admin/operations/checklist', { params: { date } }),
    toggleChecklistItem: (data) => axiosInstance.put('/admin/operations/checklist', data),
    // Returns
    getReturns: (params) => axiosInstance.get('/orders/seller-returns', { params }),
    getBadgeCounts: (params) => axiosInstance.get('/admin/badge-counts', { params }),
    getReturnDetails: (orderId) => axiosInstance.get(`/orders/${orderId}/returns`),
    approveReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/approve`, data),
    rejectReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/reject`, data),
    assignReturnDelivery: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/assign-delivery`, data),
    updateReturnQc: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/qc`, data),

    // Support Tickets
    getTickets: (params) => axiosInstance.get('/tickets/admin/all', { params }),
    updateTicketStatus: (id, status) => axiosInstance.patch(`/tickets/admin/status/${id}`, { status }),
    replyTicket: (id, text, options = {}) => {
        const { mediaUrl = "", mediaType = "", mimeType = "" } = options || {};
        return axiosInstance.post(`/tickets/reply/${id}`, { text, isAdmin: true, mediaUrl, mediaType, mimeType });
    },
    getNotifications: () => axiosInstance.get('/notifications'),
    markNotificationRead: (id) => axiosInstance.put(`/notifications/${id}/read`),
    markAllNotificationsRead: () => axiosInstance.put('/notifications/mark-all-read'),
    clearAllNotifications: () => axiosInstance.delete('/notifications/clear-all'),
    broadcastNotification: (data) => axiosInstance.post('/notifications/broadcast', data),
    getBroadcastAudienceStats: () => axiosInstance.get('/notifications/broadcast/audience-stats'),

    // Reviews
    getReviews: (params) => axiosInstance.get('/reviews/admin', { params }),
    getPendingReviews: (params) => axiosInstance.get('/reviews/admin/pending', { params }),
    updateReviewStatus: (id, status) => axiosInstance.patch(`/reviews/admin/status/${id}`, { status }),

    // Delivery Partners
    getDeliveryPartners: (params) => axiosInstance.get('/admin/delivery-partners', { params }),
    approveDeliveryPartner: (id) => axiosInstance.patch(`/admin/delivery-partners/approve/${id}`),
    rejectDeliveryPartner: (id) => axiosInstance.delete(`/admin/delivery-partners/reject/${id}`),
    updateDeliveryPartner: (id, data) => axiosInstance.put(`/admin/delivery-partners/${id}`, data),
    getActiveFleet: (params) => axiosInstance.get('/admin/active-fleet', { params }),
    getUnassignedOrders: (params) => axiosInstance.get('/admin/unassigned-orders', { params }),
    getOperatorScorecard: (params) => axiosInstance.get('/admin/operations/scorecard', { params }),
    getOperationsOrdersOverview: (params) => axiosInstance.get('/admin/operations/orders-overview', { params }),
    acknowledgeOrderDashboard: (orderId) => axiosInstance.post(`/admin/orders/${orderId}/acknowledge`),
    getExceptionQueue: () => axiosInstance.get('/admin/exceptions'),
    acknowledgeException: (id) => axiosInstance.post(`/admin/exceptions/${id}/acknowledge`),
    resolveException: (id, note) => axiosInstance.post(`/admin/exceptions/${id}/resolve`, { note }),
    assignOrderToRider: (orderId, riderId, reason = '') => axiosInstance.post(`/admin/orders/${orderId}/assign-rider`, { riderId, reason }),
    resendRiderDetails: (orderId) => axiosInstance.post(`/admin/orders/${orderId}/resend-rider-details`),
    assignGuestCourier: (orderId, data) => axiosInstance.post(`/admin/orders/${orderId}/assign-guest-courier`, data),
    searchGuestCourierDirectory: (phone, limit = 10) => axiosInstance.get('/admin/guest-courier-directory', { params: { phone, limit } }),
    resendGuestCourierLink: (assignmentId, reason) => axiosInstance.post(`/admin/guest-couriers/${assignmentId}/resend`, { reason }),
    revokeGuestCourier: (assignmentId, reason) => axiosInstance.post(`/admin/guest-couriers/${assignmentId}/revoke`, { reason }),
    replaceGuestCourier: (assignmentId, data) => axiosInstance.post(`/admin/guest-couriers/${assignmentId}/replace`, data),

    // Delivery Payouts / Funds
    getDeliveryTransactions: (params) => axiosInstance.get('/admin/delivery-transactions', { params }),
    settleTransaction: (id) => axiosInstance.put(`/admin/transactions/${id}/settle`),
    bulkSettleDelivery: () => axiosInstance.put('/admin/transactions/bulk-settle-delivery'),

    // Seller Withdrawals
    getSellerWithdrawals: (params) => axiosInstance.get('/admin/seller-withdrawals', { params }),
    getDeliveryWithdrawals: (params) => axiosInstance.get('/admin/delivery-withdrawals', { params }),
    getSellerTransactions: (params) => axiosInstance.get('/admin/seller-transactions', { params }),
    updateWithdrawalStatus: (id, data) => axiosInstance.put(`/admin/withdrawals/${id}`, data),
    // Cash Collection Hub
    getDeliveryCashBalances: (params) => axiosInstance.get('/admin/delivery-cash', { params }),
    getRiderCashDetails: (id) => axiosInstance.get(`/admin/rider-cash-details/${id}`),
    settleRiderCash: (data) => axiosInstance.post('/admin/settle-cash', data),
    getCashSettlementHistory: (params) => axiosInstance.get('/admin/cash-history', { params }),
    getGuestCodSettlements: (params) => axiosInstance.get('/admin/guest-cod-settlements', { params }),
    recordGuestPhysicalCash: (assignmentId, data) => axiosInstance.post(`/admin/guest-cod-settlements/${assignmentId}/physical-receipt`, data),

    // FAQ Management
    getFAQs: (params) => axiosInstance.get('/admin/faqs', { params }),
    createFAQ: (data) => axiosInstance.post('/admin/faqs', data),
    updateFAQ: (id, data) => axiosInstance.put(`/admin/faqs/${id}`, data),
    deleteFAQ: (id) => axiosInstance.delete(`/admin/faqs/${id}`),
    // Public FAQs (for profile pages, etc.)
    getPublicFAQs: (params) => axiosInstance.get('/public/faqs', { params }),

    // Experience Studio / Content Manager
    getExperienceSections: (params) => axiosInstance.get('/admin/experience', { params }),
    createExperienceSection: (data) => axiosInstance.post('/admin/experience', data),
    updateExperienceSection: (id, data) => axiosInstance.put(`/admin/experience/${id}`, data),
    deleteExperienceSection: (id) => axiosInstance.delete(`/admin/experience/${id}`),
    reorderExperienceSections: (items) => axiosInstance.put('/admin/experience/reorder', { items }),
    uploadExperienceBanner: (formData) => axiosInstance.post('/admin/experience/upload-banner', formData),

    // Hero config (separate hero banners + categories per page)
    getHeroConfig: (params) => axiosInstance.get('/admin/experience/hero', { params }),
    setHeroConfig: (data) => axiosInstance.put('/admin/experience/hero', data),

    // Offers Management
    getOffers: (params) => axiosInstance.get('/admin-offers', { params }),
    createOffer: (data) => axiosInstance.post('/admin-offers', data),
    updateOffer: (id, data) => axiosInstance.put(`/admin-offers/${id}`, data),
    deleteOffer: (id) => axiosInstance.delete(`/admin-offers/${id}`),
    reorderOffers: (items) => axiosInstance.put('/admin-offers/reorder', { items }),

    // Offer Sections (category → products, banner + side image)
    getOfferSections: (params) => axiosInstance.get('/admin-offer-sections', { params }),
    createOfferSection: (data) => axiosInstance.post('/admin-offer-sections', data),
    updateOfferSection: (id, data) => axiosInstance.put(`/admin-offer-sections/${id}`, data),
    deleteOfferSection: (id) => axiosInstance.delete(`/admin-offer-sections/${id}`),
    reorderOfferSections: (items) => axiosInstance.put('/admin-offer-sections/reorder', { items }),

    // Coupons & Promos
    getCoupons: (params) => axiosInstance.get('/admin/coupons', { params }),
    createCoupon: (data) => axiosInstance.post('/admin/coupons', data),
    updateCoupon: (id, data) => axiosInstance.put(`/admin/coupons/${id}`, data),
    deleteCoupon: (id) => axiosInstance.delete(`/admin/coupons/${id}`),

    // Reward campaigns
    getRewardCampaigns: (params) => axiosInstance.get('/rewards/admin/campaigns', { params }),
    createRewardCampaign: (data) => axiosInstance.post('/rewards/admin/campaigns', data),
    updateRewardCampaign: (id, data) => axiosInstance.put(`/rewards/admin/campaigns/${id}`, data),
    updateRewardCampaignStatus: (id, status) => axiosInstance.put(`/rewards/admin/campaigns/${id}/status`, { status }),
    deleteRewardCampaign: (id) => axiosInstance.delete(`/rewards/admin/campaigns/${id}`),
    getRewardAnalytics: (params) => axiosInstance.get('/rewards/admin/analytics', { params }),
    getRewardSettlements: (params) => axiosInstance.get('/rewards/admin/settlements', { params }),

    // Staff/Sub-admin Management
    getStaffList: () => axiosInstance.get('/admin/staff'),
    createStaff: (data) => axiosInstance.post('/admin/staff', data),
    updateStaff: (id, data) => axiosInstance.put(`/admin/staff/${id}`, data),
    deleteStaff: (id) => axiosInstance.delete(`/admin/staff/${id}`),
    disableStaff: (id, reason) => axiosInstance.post(`/admin/staff/${id}/disable`, { reason }),

    // Custom Admin Roles
    getAdminRoles: () => axiosInstance.get('/admin/roles'),
    ensureSystemRoles: () => axiosInstance.post('/admin/roles/ensure-system'),
    createAdminRole: (data) => axiosInstance.post('/admin/roles', data),
    updateAdminRole: (id, data) => axiosInstance.put(`/admin/roles/${id}`, data),
    deleteAdminRole: (id) => axiosInstance.delete(`/admin/roles/${id}`),

    // Active Sessions & Login Activity
    getLoginActivities: (params) => axiosInstance.get('/admin/login-activities', { params }),
    terminateSession: (id) => axiosInstance.delete(`/admin/login-activities/${id}`),
    getSystemHealth: () => axiosInstance.get('/admin/system-health'),
    getSystemTraffic: (params) => axiosInstance.get('/admin/system-health/traffic', { params }),
    getSystemStorage: (params) => axiosInstance.get('/admin/system-health/storage', { params }),
    getSystemDatabase: () => axiosInstance.get('/admin/system-health/database'),

    // Order lifecycle
    listDisputes: (params) => axiosInstance.get('/orders/disputes', { params }),
    resolveDispute: (disputeId, data) => axiosInstance.put(`/orders/disputes/${disputeId}/resolve`, data),

    // Complaint Window (replaces disputes — BRD section 4)
    listComplaints: (params) => axiosInstance.get('/complaints', { params }),
    getComplaint: (complaintId) => axiosInstance.get(`/complaints/${complaintId}`),
    getOrderComplaint: (orderId) => axiosInstance.get(`/complaints/order/${orderId}`),
    acknowledgeFeedback: (complaintId) => axiosInstance.post(`/complaints/${complaintId}/acknowledge`),
    logComplaintCall: (complaintId, data) => axiosInstance.post(`/complaints/${complaintId}/calls`, data),
    assignComplaint: (complaintId, data) => axiosInstance.post(`/complaints/${complaintId}/assign`, data),
    refundComplaint: (complaintId) => axiosInstance.post(`/complaints/${complaintId}/refund`),
    closeComplaint: (complaintId, data) => axiosInstance.post(`/complaints/${complaintId}/close`, data),

    // Seller Settlement (BRD section 5)
    listSettlements: (params) => axiosInstance.get('/settlements', { params }),
    getSettlement: (orderId) => axiosInstance.get(`/settlements/${orderId}`),
    setSettlementIssues: (orderId, data) => axiosInstance.patch(`/settlements/${orderId}/issues`, data),
    reviewSettlement: (orderId) => axiosInstance.post(`/settlements/${orderId}/review`),
    paySettlement: (orderId, data) => axiosInstance.post(`/settlements/${orderId}/pay`, data),
    retrySettlement: (orderId, data) => axiosInstance.post(`/settlements/${orderId}/retry`, data),
    getSettlementInvoice: (orderId) => axiosInstance.get(`/settlements/${orderId}/invoice`),

    // Bulk Settlement (BRD section 6)
    listBulkSettlementSellers: () => axiosInstance.get('/settlements/bulk/sellers'),
    listSellerUnsettledOrders: (sellerId) => axiosInstance.get(`/settlements/bulk/seller/${sellerId}/orders`),
    previewBulkSettlement: (data) => axiosInstance.post('/settlements/bulk/preview', data),
    payBulkSettlement: (data) => axiosInstance.post('/settlements/bulk/pay', data),
    listBulkSettlementsBRD: (params) => axiosInstance.get('/settlements/bulk', { params }),
    getBulkSettlementBRD: (refNo) => axiosInstance.get(`/settlements/bulk/${refNo}`),
    updateDeliveryTimer: (orderId, data) => axiosInstance.put(`/orders/${orderId}/delivery-timer`, data),
    adminRescheduleOrder: (orderId, data) => axiosInstance.put(`/orders/reschedule/${orderId}/admin`, data),
    adjustOrder: (orderId, data) => axiosInstance.put(`/orders/${orderId}/adjust`, data),
    previewAdjustOrder: (orderId, data) => axiosInstance.post(`/orders/${orderId}/adjust-preview`, data),
    requestProductReplacement: (orderId, data) => axiosInstance.post(`/orders/${orderId}/replacements`, data),
    splitOrderDelivery: (orderId, data) => axiosInstance.post(`/orders/${orderId}/split-delivery`, data),
    updateSplitDeliveryStatus: (orderId, splitId, data) =>
        axiosInstance.put(`/orders/${orderId}/split-delivery/${splitId}/status`, data),
    logisticsOverride: (orderId, data) => axiosInstance.put(`/orders/${orderId}/logistics/override`, data),
    getStoreDeliveryPolicy: (storeId) =>
        axiosInstance.get(`/orders/stores/${storeId}/delivery-policy`),
    updateStoreDeliveryPolicy: (storeId, data) =>
        axiosInstance.put(`/orders/stores/${storeId}/delivery-policy`, data),

    // Admin/operator phone orders (create on behalf of a customer, pay-by-link)
    lookupCustomerByPhone: (phone) =>
        axiosInstance.get('/orders/admin/phone-order/lookup-customer', { params: { phone } }),
    createPhoneOrder: (data) => axiosInstance.post('/orders/admin/phone-order', data),
    getDeliverySlots: (params) => axiosInstance.get('/orders/scheduling/slots', { params }),

    // Advance order booking (admin-curated preorders)
    listAdvanceBookings: (params) =>
        axiosInstance.get("/orders/admin/advance-bookings", { params }),
    createAdvanceBooking: (data) =>
        axiosInstance.post("/orders/admin/advance-bookings", data),
    updateAdvanceBooking: (campaignId, data) =>
        axiosInstance.put(`/orders/admin/advance-bookings/${campaignId}`, data),
    deleteAdvanceBooking: (campaignId) =>
        axiosInstance.delete(`/orders/admin/advance-bookings/${campaignId}`),
    cancelAdvanceBooking: (campaignId, data) =>
        axiosInstance.put(`/orders/admin/advance-bookings/${campaignId}/cancel`, data),
};
