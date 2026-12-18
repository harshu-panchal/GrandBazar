import React, { useEffect, useRef } from 'react';
import Header from './Header';
import Footer from './Footer';
import BottomNav from './BottomNav';
import MiniCart from '../shared/MiniCart';
import MainLocationHeader from '../shared/MainLocationHeader';
import ProductDetailSheet from '../shared/ProductDetailSheet';
import MobileFooterMessage from './MobileFooterMessage';
import LocationDrawer from '../shared/LocationDrawer';
import EnableLocationPopup from '../shared/EnableLocationPopup';
import { useProductDetail } from '../../context/ProductDetailContext';
import { useLocation as useAppLocation } from '../../context/LocationContext';
import { cn } from '@/lib/utils';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@core/context/AuthContext';
import { onReturnPickupOtp, onReturnDropOtp } from '@core/services/orderSocket';
import { toast } from 'sonner';
import { ShieldCheck, Package } from 'lucide-react';

const CustomerLayout = ({ children, showHeader: showHeaderProp, fullHeight = false, showCart: showCartProp, showBottomNav: showBottomNavProp }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const { isOpen: isProductDetailOpen, closeProduct } = useProductDetail();
    const { user, token } = useAuth();
    const { isLocationPickerOpen, closeLocationPicker } = useAppLocation();

    // Redirect to Home '/' when back button is pressed on any bottom navbar tab page
    useEffect(() => {
        const bottomNavPaths = ['/stores', '/shop-by-store', '/categories', '/orders', '/profile'];
        const currentPath = location.pathname.replace(/\/$/, '') || '/';

        if (!bottomNavPaths.includes(currentPath)) return;

        const handlePopState = () => {
            navigate('/', { replace: true });
        };

        window.addEventListener('popstate', handlePopState);
        return () => {
            window.removeEventListener('popstate', handlePopState);
        };
    }, [location.pathname, navigate]);

    // Opening the product detail sheet doesn't push browser history, so hardware
    // back had nothing to consume and fell through to the WebView's "exit app"
    // prompt instead of closing the sheet. Push an entry on open and close on
    // back; if the sheet is closed some other way (the X button), consume that
    // same entry with history.back() so a real back-press isn't left one behind.
    const wasProductDetailOpenRef = useRef(false);
    useEffect(() => {
        if (isProductDetailOpen && !wasProductDetailOpenRef.current) {
            window.history.pushState({ productDetailSheet: true }, '');
        } else if (!isProductDetailOpen && wasProductDetailOpenRef.current) {
            if (window.history.state?.productDetailSheet) {
                window.history.back();
            }
        }
        wasProductDetailOpenRef.current = isProductDetailOpen;
    }, [isProductDetailOpen]);

    useEffect(() => {
        const handleProductDetailPopState = () => {
            if (isProductDetailOpen) {
                closeProduct();
            }
        };
        window.addEventListener('popstate', handleProductDetailPopState);
        return () => {
            window.removeEventListener('popstate', handleProductDetailPopState);
        };
    }, [isProductDetailOpen, closeProduct]);

    // Listen for Return OTPs (Real-time Alert for Customer)
    useEffect(() => {
        if (!token || !user) return;

        const cleanupPickup = onReturnPickupOtp(() => token, (payload) => {
            console.log('[CustomerLayout] Return Pickup OTP Received:', payload);
            toast.custom((t) => (
                <div className="bg-white border-2 border-brand-600 rounded-3xl p-5 shadow-2xl animate-in slide-in-from-bottom-full duration-500 max-w-md w-full">
                    <div className="flex items-start gap-4">
                        <div className="h-12 w-12 bg-brand-100 rounded-2xl flex items-center justify-center text-brand-600 shrink-0">
                            <ShieldCheck size={28} />
                        </div>
                        <div className="flex-1">
                            <h3 className="text-lg font-black text-slate-900 leading-tight mb-1">Return Pickup OTP</h3>
                            <p className="text-sm text-slate-500 font-medium mb-3">
                                Share this code with the delivery partner to confirm your return pickup.
                            </p>
                            <div className="flex items-center gap-2">
                                <span className="text-3xl font-black tracking-[0.2em] text-brand-600 bg-brand-50 px-4 py-2 rounded-xl border border-brand-100">
                                    {payload.otp}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            ), { duration: 15000, position: 'top-center' });
        });

        const cleanupDrop = onReturnDropOtp(() => token, (payload) => {
            console.log('[CustomerLayout] Return Drop OTP Received:', payload);
            toast.custom((t) => (
                <div className="bg-white border-2 border-green-600 rounded-3xl p-5 shadow-2xl animate-in slide-in-from-bottom-full duration-500 max-w-md w-full">
                    <div className="flex items-start gap-4">
                        <div className="h-12 w-12 bg-green-100 rounded-2xl flex items-center justify-center text-green-600 shrink-0">
                            <Package size={28} />
                        </div>
                        <div className="flex-1">
                            <h3 className="text-lg font-black text-slate-900 leading-tight mb-1">Return Received Alert</h3>
                            <p className="text-sm text-slate-500 font-medium mb-3">
                                Use this code to confirm that your return has reached the seller.
                            </p>
                            <div className="flex items-center gap-2">
                                <span className="text-3xl font-black tracking-[0.2em] text-green-600 bg-green-50 px-4 py-2 rounded-xl border border-green-100">
                                    {payload.otp}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            ), { duration: 15000, position: 'top-center' });
        });

        return () => {
            cleanupPickup();
            cleanupDrop();
        };
    }, [token, user]);

    // Route-based visibility logic
    const path = location.pathname.replace(/\/$/, '') || '/';

    const hideHeaderRoutes = ['/', '/categories', '/orders', '/transactions', '/refunds', '/reviews', '/profile', '/profile/edit', '/wishlist', '/addresses', '/wallet', '/rewards', '/support', '/privacy', '/about', '/terms', '/checkout', '/search', '/chat'];
    const hideBottomNavRoutes = ['/checkout', '/search', '/chat', '/return-policy', '/returns'];
    const hideCartRoutes = ['/checkout', '/search', '/chat', '/terms', '/privacy', '/return-policy'];

    // If props are passed, use them. Otherwise, use route-based logic.
    const showHeader = showHeaderProp !== undefined ? showHeaderProp : (!hideHeaderRoutes.includes(path) && !path.startsWith('/category') && !path.startsWith('/orders') && !path.startsWith('/store') && !path.startsWith('/preorder'));

    // hideHeaderRoutes above is a mobile decision: those pages carry their own
    // sticky back-bar instead of the site header. On desktop that left them with
    // no chrome at all (no logo, search, cart or nav), because the `Header`
    // stub renders null and only Home/Categories mount the real
    // MainLocationHeader themselves. Past md, mount it here for every other
    // route except the deliberately full-screen ones.
    const ownsHeaderRoutes = ['/', '/categories', '/search', '/chat'];
    const showDesktopHeader = !ownsHeaderRoutes.includes(path);
    const showBottomNav = showBottomNavProp !== undefined ? showBottomNavProp : !hideBottomNavRoutes.includes(path);
    const showCart = showCartProp !== undefined ? showCartProp : (!hideCartRoutes.includes(path) && !path.startsWith('/orders'));

    // Condition to hide the MobileFooterMessage ("India's last minute app") on specific pages
    const hideFooterMessageRoutes = ['/profile', '/profile/edit'];
    const showFooterMessage = showBottomNav && !hideFooterMessageRoutes.includes(path) && !path.startsWith('/category');

    // Hide elements on mobile only when product detail is open
    // On desktop, we want to keep the header visible even if the modal is open
    const finalShowHeaderMobile = showHeader && !isProductDetailOpen;
    const finalShowBottomNavMobile = showBottomNav && !isProductDetailOpen;
    const finalShowFooterMessageMobile = showFooterMessage && !isProductDetailOpen;

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
            {/* Desktop-only site header for routes that don't mount their own. */}
            {showDesktopHeader && (
                <div className="hidden md:block">
                    <MainLocationHeader />
                </div>
            )}
            {finalShowHeaderMobile && (
                <div className="block md:hidden">
                    <Header />
                </div>
            )}

            <main className={cn("flex-1 [@media(min-width:768px)_and_(min-height:501px)]:pb-0", !showHeader && "pt-0", showDesktopHeader && "md:pt-[88px]", !fullHeight && "pb-[calc(64px+env(safe-area-inset-bottom))] landscape:pb-[calc(54px+env(safe-area-inset-bottom))]")}>
                {children}
            </main>

            {showCart && <MiniCart />}
            <ProductDetailSheet />
            <LocationDrawer
                isOpen={isLocationPickerOpen}
                onClose={closeLocationPicker}
            />
            <EnableLocationPopup />

            <div className="hidden [@media(min-width:768px)_and_(min-height:501px)]:block">
                <Footer />
            </div>

            {/* Mobile Footer Message logic */}
            <div className="[@media(min-width:768px)_and_(min-height:501px)]:hidden">
                {finalShowFooterMessageMobile && <MobileFooterMessage />}
            </div>

            {/* Bottom Nav logic — BottomNav's own root already carries md:hidden, so this
                is the sole visibility rule; a separate "desktop" wrapper here would be
                self-defeating (BottomNav hides itself past the md breakpoint regardless
                of an outer wrapper), and rotating past 768px would drop the nav with no
                fallback. */}
            {finalShowBottomNavMobile && <BottomNav />}
        </div>
    );
};

export default CustomerLayout;
