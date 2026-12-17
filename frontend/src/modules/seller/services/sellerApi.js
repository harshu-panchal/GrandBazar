import axiosInstance from '@core/api/axios';
import { getWithDedupe } from '@core/api/dedupe';

export const sellerApi = {
    login: (data) => axiosInstance.post('/seller/login', data),
    signup: (data) => {
        if (data instanceof FormData) {
            return axiosInstance.post('/seller/signup', data);
        }
        return axiosInstance.post('/seller/signup', data);
    },
    validateInvite: (token) => axiosInstance.get(`/seller/invite/${token}`),
    sendVerificationOtp: (data) => axiosInstance.post('/seller/verification/send-otp', data),
    verifyVerificationOtp: (data) => axiosInstance.post('/seller/verification/verify-otp', data),
    sendForgotPasswordOtp: (data) => axiosInstance.post('/seller/forgot-password/send-otp', data),
    verifyForgotPasswordOtp: (data) => axiosInstance.post('/seller/forgot-password/verify-otp', data),
    resetPassword: (data) => axiosInstance.post('/seller/forgot-password/reset', data),
    // Products
    getProducts: (params) => axiosInstance.get('/products/seller/me', { params }),
    getProductById: (id) => axiosInstance.get(`/products/${id}`),
    createProduct: (data) => axiosInstance.post('/products', data),
    updateProduct: (id, data) => axiosInstance.put(`/products/${id}`, data),
    deleteProduct: (id) => axiosInstance.delete(`/products/${id}`),
    getSuggestedAddons: (id) => axiosInstance.get(`/products/${id}/suggested-addons`),
    estimateCustomerPrice: (data) => axiosInstance.post('/products/seller/estimate-customer-price', data),

    // Catalog
    getCatalogProducts: (params) => axiosInstance.get('/catalog', { params }),
    getCatalogProductById: (id) => axiosInstance.get(`/catalog/${id}`),
    claimCatalogProduct: (data) => axiosInstance.post('/catalog/claim', data),
    bulkClaimCatalogProducts: (data) => axiosInstance.post('/catalog/claim-bulk', data),
    getAvailableCatalogBundles: () => axiosInstance.get('/catalog/bundles/available'),
    getCatalogBundleProducts: (id) => axiosInstance.get(`/catalog/bundles/${id}`),
    importCatalogBundles: (data) => axiosInstance.post('/catalog/bundles/import', data),
    getUnpublishedProducts: () => axiosInstance.get('/products/seller/unpublished'),
    publishProductPricing: (id, data) => axiosInstance.patch(`/products/seller/${id}/publish`, data),
    bulkPublishProductPricing: (data) => axiosInstance.patch('/products/seller/publish-bulk', data),
    toggleProductStatus: (id) => axiosInstance.patch(`/products/seller/${id}/toggle-status`),
    pauseProduct: (id, hours) => axiosInstance.patch(`/products/seller/${id}/pause`, { hours }),
    unpauseProduct: (id) => axiosInstance.patch(`/products/seller/${id}/unpause`),

    // Categories (Public)
    getCategories: (params) => axiosInstance.get('/admin/categories', { params }),
    getCategoryTree: () => axiosInstance.get('/admin/categories', { params: { tree: true } }),

    // Stores (multi-shop owner)
    getStores: () => axiosInstance.get('/seller/stores'),
    createStore: (data) => axiosInstance.post('/seller/stores', data),
    resubmitStoreKyc: (storeId, data) =>
        axiosInstance.patch(`/seller/stores/${storeId}/kyc-resubmit`, data),
    switchStore: (storeId) => axiosInstance.post('/seller/stores/switch', { storeId }),
    toggleStoreActive: (storeId) => axiosInstance.patch(`/seller/stores/${storeId}/toggle-active`),
    updateStoreCategories: (storeId, categories) =>
        axiosInstance.put(`/seller/stores/${storeId}`, { categories }),

    // Others
    getDashboard: (params) => axiosInstance.get('/seller/dashboard', { params }),
    getStats: (range) => axiosInstance.get('/seller/stats', { params: { range } }),
    getReviews: (params) => axiosInstance.get('/reviews/seller/mine', { params }),
    // ttl: 0 — no stale-read risk (sellers need fresh data after actions), but still
    // collapses genuinely concurrent identical calls (e.g. DashboardLayout's alert
    // poll and Orders.jsx firing on the same socket event with the same params).
    getOrders: (params) => getWithDedupe('/orders/seller-orders', params, { ttl: 0 }),
    getOrderDetails: (orderId) => axiosInstance.get(`/orders/details/${orderId}`),
    getOrderReviews: (orderId, params) => axiosInstance.get(`/reviews/seller/order/${orderId}`, { params }),
    getOrderInvoice: (orderId) => axiosInstance.get(`/orders/${orderId}/invoice/seller`),
    updateOrderStatus: (orderId, data) => axiosInstance.put(`/orders/status/${orderId}`, data),
    markOrderPacked: (orderId) => axiosInstance.put(`/orders/${orderId}/seller-packed`),
    resendDeliveryRequest: (orderId) => axiosInstance.put(`/orders/${orderId}/resend-delivery-request`),
    searchGuestCourierDirectory: (phone, taskType = 'forward_delivery', limit = 10) =>
        axiosInstance.get(`/orders/seller/${taskType === 'return_pickup' ? 'returns/' : ''}guest-couriers`, { params: { phone, limit } }),
    assignGuestCourier: (orderId, taskType, data) =>
        axiosInstance.post(`/orders/seller/${taskType === 'return_pickup' ? 'returns' : 'orders'}/${orderId}/guest-courier`, data),
    resendGuestCourierLink: (assignmentId, taskType, reason) =>
        axiosInstance.post(`/orders/seller/${taskType === 'return_pickup' ? 'returns' : 'orders'}/guest-couriers/${assignmentId}/resend`, { reason }),
    revokeGuestCourier: (assignmentId, taskType, reason) =>
        axiosInstance.post(`/orders/seller/${taskType === 'return_pickup' ? 'returns' : 'orders'}/guest-couriers/${assignmentId}/revoke`, { reason }),
    replaceGuestCourier: (assignmentId, taskType, data) =>
        axiosInstance.post(`/orders/seller/${taskType === 'return_pickup' ? 'returns' : 'orders'}/guest-couriers/${assignmentId}/replace`, data),
    bulkUpdateOrderStatus: (data) => axiosInstance.put('/orders/status/bulk', data),
    getEarnings: () => axiosInstance.get('/seller/earnings'),
    getWalletSummary: () => axiosInstance.get('/seller/wallet/summary'),
    getCodCommissionSummary: () => axiosInstance.get('/seller/cod-commission/summary'),
    initiateCodCommissionPayment: (data) => axiosInstance.post('/seller/cod-commission/initiate', data),
    verifyCodCommissionPayment: (data) => axiosInstance.post('/seller/cod-commission/verify', data),
    getBulkSettlements: (params) => axiosInstance.get('/seller/finance/bulk-settlements', { params }),
    getProfile: (params) => axiosInstance.get('/seller/profile', { params }),
    getDeliverySettings: () => axiosInstance.get('/seller/delivery-settings'),
    updateProfile: (data) => axiosInstance.put('/seller/profile', data),
    getStorefrontLayout: () => axiosInstance.get('/seller/storefront-layout'),
    saveStorefrontLayoutDraft: (sections) =>
        axiosInstance.put('/seller/storefront-layout/draft', { sections }),
    publishStorefrontLayout: (sections) =>
        axiosInstance.post('/seller/storefront-layout/publish', { sections }),

    // Stock
    adjustStock: (data) => axiosInstance.post('/products/adjust-stock', data),
    adjustVariantStock: (data) => axiosInstance.post('/products/adjust-variant-stock', data),
    getStockHistory: () => axiosInstance.get('/products/stock-history'),

    // Notifications
    getNotifications: () => axiosInstance.get('/notifications'),
    markNotificationRead: (id) => axiosInstance.put(`/notifications/${id}/read`),
    markAllNotificationsRead: () => axiosInstance.put('/notifications/mark-all-read'),
    clearAllNotifications: () => axiosInstance.delete('/notifications/clear-all'),
    deleteNotification: (id) => axiosInstance.delete(`/notifications/${id}`),
    getAdminMessages: (params) => axiosInstance.get('/seller/messages', { params }),
    markAdminMessageRead: (id) => axiosInstance.patch(`/seller/messages/${id}/read`),
    markAllAdminMessagesRead: () => axiosInstance.patch(`/seller/messages/all/read`, { markAll: true }),

    // Money Requests
    requestWithdrawal: (data) => axiosInstance.post('/seller/request-withdrawal', data),

    // Returns
    getReturns: (params) => axiosInstance.get('/orders/seller-returns', { params }),
    getReturnDetails: (orderId) => axiosInstance.get(`/orders/${orderId}/returns`),
    approveReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/approve`, data),
    rejectReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/reject`, data),
    assignReturnDelivery: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/assign-delivery`, data),
    getReturnDropOtpStatus: (orderId) => axiosInstance.get(`/orders/workflow/${orderId}/return-drop-otp`),

    // Coupons
    getCoupons: () => axiosInstance.get('/seller/coupons'),
    createCoupon: (data) => axiosInstance.post('/seller/coupons', data),
    updateCoupon: (id, data) => axiosInstance.put(`/seller/coupons/${id}`, data),
    deleteCoupon: (id) => axiosInstance.delete(`/seller/coupons/${id}`),

    // Rewards
    getRewardCampaigns: () => axiosInstance.get('/rewards/seller/campaigns'),
    createRewardCampaign: (data) => axiosInstance.post('/rewards/seller/campaigns', data),
    updateRewardCampaign: (id, data) => axiosInstance.put(`/rewards/seller/campaigns/${id}`, data),
    getRewardAnalytics: () => axiosInstance.get('/rewards/seller/analytics'),

    // Sub-Seller/Staff Management
    getStaffList: () => axiosInstance.get('/seller/staff'),
    getStaffOverview: () => axiosInstance.get('/seller/staff/overview'),
    createStaff: (data) => axiosInstance.post('/seller/staff', data),
    updateStaff: (id, data) => axiosInstance.put(`/seller/staff/${id}`, data),
    deleteStaff: (id) => axiosInstance.delete(`/seller/staff/${id}`),

    // Custom seller role management (per-shop or account-wide scope).
    getSellerRoles: () => axiosInstance.get('/seller/roles'),
    createSellerRole: (data) => axiosInstance.post('/seller/roles', data),
    updateSellerRole: (id, data) => axiosInstance.put(`/seller/roles/${id}`, data),
    deleteSellerRole: (id) => axiosInstance.delete(`/seller/roles/${id}`),

    // Business model
    getBusinessModel: () => axiosInstance.get('/seller/business-model'),
    chooseBusinessModel: (data) => axiosInstance.post('/seller/business-model/choose', data),
    requestBusinessModelSwitch: (data) => axiosInstance.post('/seller/business-model/request-switch', data),
    previewCommission: (params) => axiosInstance.get('/seller/commission-preview', { params }),

    getSubscriptionPlans: () => axiosInstance.get('/seller/subscription/plans'),
    getSubscriptionStatus: () => axiosInstance.get('/seller/subscription/status'),
    initiateSubscriptionPayment: (data) => axiosInstance.post('/seller/subscription/pay', data),
    verifySubscriptionPayment: (data) =>
        axiosInstance.post('/seller/subscription/payment/verify', data),
    submitSubscriptionPayment: (formData) =>
        axiosInstance.post('/seller/subscription/payment-request', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        }),

    // Scheduling & lifecycle
    getSchedulingSettings: () => axiosInstance.get('/orders/scheduling/settings'),
    updateSchedulingSettings: (data) => axiosInstance.put('/orders/scheduling/settings', data),
    getDeliveryPolicy: () => axiosInstance.get('/orders/delivery-policy'),
    updateDeliveryPolicy: (data) => axiosInstance.put('/orders/delivery-policy', data),
    markOrderReadyForPickup: (orderId) => axiosInstance.post(`/orders/${orderId}/pickup/ready`),
    verifyCustomerPickup: (orderId, data) => axiosInstance.post(`/orders/${orderId}/pickup/verify-seller`, data),
    resendPickupOtp: (orderId) => axiosInstance.post(`/orders/${orderId}/pickup/resend-otp`),
    resendDeliveryOtp: (orderId) => axiosInstance.post(`/orders/${orderId}/delivery/resend-otp`),
    listCampaigns: (params) => axiosInstance.get('/orders/campaigns', { params }),
    createCampaign: (data) => axiosInstance.post('/orders/campaigns', data),
    updateCampaign: (campaignId, data) => axiosInstance.put(`/orders/campaigns/${campaignId}`, data),
    cancelCampaign: (campaignId, data) => axiosInstance.put(`/orders/campaigns/${campaignId}/cancel`, data),
    approveReschedule: (orderId, data) => axiosInstance.put(`/orders/reschedule/${orderId}/approve`, data),
    rejectReschedule: (orderId, data) => axiosInstance.put(`/orders/reschedule/${orderId}/reject`, data),
    updateDeliveryTimer: (orderId, data) => axiosInstance.put(`/orders/${orderId}/delivery-timer`, data),
    sellerReschedule: (orderId, data) => axiosInstance.put(`/orders/reschedule/${orderId}/seller`, data),
    approveItemAddition: (orderId, data) => axiosInstance.post(`/orders/${orderId}/item-addition/approve`, data),
    rejectItemAddition: (orderId, data) => axiosInstance.post(`/orders/${orderId}/item-addition/reject`, data),
    getAvailableDeliverySlots: (params) => axiosInstance.get(`/orders/scheduling/slots`, { params }),
    // Phone orders (create on behalf of a customer, pay-by-link). Distinct
    // from getProducts above (-> /products/seller/me, the full catalog-
    // management endpoint, gated by products:read): this hits plain
    // /products with a text search + sellerId scope, gated only by
    // orders:write, so sub-staff with order permissions but not product
    // permissions can still use the phone-order picker.
    searchOwnProducts: (params) => axiosInstance.get('/products', { params }),
    lookupCustomerByPhone: (phone) =>
        axiosInstance.get('/orders/seller/phone-order/lookup-customer', { params: { phone } }),
    createPhoneOrder: (data) => axiosInstance.post('/orders/seller/phone-order', data),
    adjustOrder: (orderId, data) => axiosInstance.put(`/orders/${orderId}/adjust`, data),
    previewAdjustOrder: (orderId, data) => axiosInstance.post(`/orders/${orderId}/adjust-preview`, data),
    partialCancelOrder: (orderId, data) => axiosInstance.put(`/orders/${orderId}/partial-cancel`, data),
    requestProductReplacement: (orderId, data) => axiosInstance.post(`/orders/${orderId}/replacements`, data),
    splitOrderDelivery: (orderId, data) => axiosInstance.post(`/orders/${orderId}/split-delivery`, data),
    updateSplitDeliveryStatus: (orderId, splitId, data) =>
        axiosInstance.put(`/orders/${orderId}/split-delivery/${splitId}/status`, data),
    getOrderModificationHistory: (orderId) => axiosInstance.get(`/orders/${orderId}/modifications`),
    updateSelfLogistics: (orderId, data) => axiosInstance.put(`/orders/${orderId}/logistics/self`, data),
    uploadMedia: (formData, config = {}) => axiosInstance.post('/media/upload', formData, config),

    // Complaint Window — seller sees complaints against their products and
    // approves an amount or rejects (BRD CMP-13 / SLV-07).
    listComplaints: (params) => axiosInstance.get('/complaints/seller/mine', { params }),
    getComplaint: (complaintId) => axiosInstance.get(`/complaints/seller/${complaintId}`),
    complaintSellerDecision: (complaintId, data) =>
        axiosInstance.post(`/complaints/${complaintId}/seller-decision`, data),

    // Seller Settlement view (own orders + settlement invoice, BRD SLV-01..07)
    listSettlements: (params) => axiosInstance.get('/settlements/seller/mine', { params }),
    getSettlementInvoice: (orderId) =>
        axiosInstance.get(`/settlements/seller/${orderId}/invoice`),
};
