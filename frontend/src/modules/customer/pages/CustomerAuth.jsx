import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@core/context/AuthContext';
import { useSettings } from '@core/context/SettingsContext';
import { useLocation as useCustomerLocation } from '../context/LocationContext';
import {
    Phone,
    ShieldCheck,
    User,
    ShoppingBag,
    ChevronRight,
    MapPin,
    Zap,
    Utensils,
    Smartphone,
    ShoppingBasket,
    Heart,
    Star,
    ChevronLeft,
    Mail,
    Gift,
    LifeBuoy,
    CheckCircle2,
    XCircle,
    Loader2
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { customerApi } from '../services/customerApi';
import BgImage from '@/assets/image.jpg';
import ZintoLogo from '@/assets/zinto_logo.png';

const CATEGORIES = [
    {
        title: "Grocery",
        icon: <ShoppingBasket size={28} />,
        color: "#ecfeff",
        ring: "var(--primary)",
        text: "var(--brand-500)",
        theme: "var(--primary)",
        shadow: "rgba(97, 218, 251, 0.3)",
        img: "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&q=80&w=600"
    },
    {
        title: "Store",
        icon: <Smartphone size={28} />,
        color: "#f0f9ff",
        ring: "var(--brand-400)",
        text: "#0369a1",
        theme: "var(--brand-500)",
        shadow: "rgba(14, 165, 233, 0.3)",
        img: "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&q=80&w=600"
    },
    {
        title: "Food",
        icon: <Utensils size={28} />,
        color: "#f0fdfa",
        ring: "#22d3ee",
        text: "#0e7490",
        theme: "var(--brand-500)",
        shadow: "rgba(14, 165, 233, 0.3)",
        img: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&q=80&w=600"
    },
    {
        title: "Health",
        icon: <ShieldCheck size={28} />,
        color: "#eff6ff",
        ring: "#60a5fa",
        text: "#1d4ed8",
        theme: "#3b82f6",
        shadow: "rgba(59, 130, 246, 0.3)",
        img: "https://images.unsplash.com/photo-1512678080530-7760d81faba6?q=80&w=1200&auto=format&fit=crop"
    },
];

const CustomerAuth = () => {
    const [isLogin, setIsLogin] = useState(() => {
        try {
            const saved = sessionStorage.getItem('auth_isLogin');
            return saved !== null ? JSON.parse(saved) : true;
        } catch {
            return true;
        }
    });
    const [isLoading, setIsLoading] = useState(false);
    const [showOtp, setShowOtp] = useState(() => {
        try {
            const saved = sessionStorage.getItem('auth_showOtp');
            return saved !== null ? JSON.parse(saved) : false;
        } catch {
            return false;
        }
    });
    const [timer, setTimer] = useState(0);
    const [carouselIndex, setCarouselIndex] = useState(0);
    const { login } = useAuth();
    const { refreshLocation } = useCustomerLocation();
    const { settings } = useSettings();
    const appName = settings?.appName || 'App';
    const logoUrl = settings?.logoUrl || '';
    const faviconUrl = settings?.faviconUrl || '';
    const displayFavicon = faviconUrl || logoUrl || '';
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const referralCodeFromLink = searchParams.get('ref') || '';

    const [formData, setFormData] = useState(() => {
        try {
            const saved = sessionStorage.getItem('auth_formData');
            const parsed = saved !== null ? JSON.parse(saved) : null;
            if (parsed) {
                // A code already typed/saved in this session wins over the link —
                // don't clobber it if the page reloads without a ?ref= param.
                return { referralCode: referralCodeFromLink, ...parsed };
            }
            return {
                phone: '',
                otp: '',
                name: '',
                email: '',
                referralCode: referralCodeFromLink
            };
        } catch {
            return {
                phone: '',
                otp: '',
                name: '',
                email: '',
                referralCode: referralCodeFromLink
            };
        }
    });
    const [agreedToTerms, setAgreedToTerms] = useState(false);
    // 'idle' | 'checking' | 'valid' | 'invalid' — referral code is optional, so
    // this only gates submission once the user has actually typed something.
    const [referralStatus, setReferralStatus] = useState('idle');
    const [referrerName, setReferrerName] = useState('');

    useEffect(() => {
        if (isLogin) return;
        const code = (formData.referralCode || '').trim();
        if (!code) {
            setReferralStatus('idle');
            setReferrerName('');
            return;
        }

        setReferralStatus('checking');
        const timer = setTimeout(async () => {
            try {
                const res = await customerApi.validateReferralCode(code);
                setReferralStatus('valid');
                setReferrerName(res.data?.result?.referrerName || '');
            } catch {
                setReferralStatus('invalid');
                setReferrerName('');
            }
        }, 500);

        return () => clearTimeout(timer);
    }, [formData.referralCode, isLogin]);
    const [authMode, setAuthMode] = useState(() => {
        try {
            const saved = sessionStorage.getItem('auth_authMode');
            return saved !== null ? JSON.parse(saved) : 'phone';
        } catch {
            return 'phone';
        }
    });
    const [emailLoginData, setEmailLoginData] = useState(() => {
        try {
            const saved = sessionStorage.getItem('auth_emailLoginData');
            return saved !== null ? JSON.parse(saved) : { email: '' };
        } catch {
            return { email: '' };
        }
    });
    const [isEmailLoading, setIsEmailLoading] = useState(false);
    const [otpExpiryTimer, setOtpExpiryTimer] = useState(300);
    // Bumped on every OTP send/resend so the expiry-countdown effect below
    // (keyed only on `showOtp`, which stays true across a resend) re-runs
    // and picks up the freshly cleared sessionStorage expiry time instead of
    // continuing to count down from the original send.
    const [otpRequestId, setOtpRequestId] = useState(0);

    const activeCategory = CATEGORIES[carouselIndex];

    useEffect(() => {
        sessionStorage.setItem('auth_formData', JSON.stringify(formData));
    }, [formData]);

    useEffect(() => {
        sessionStorage.setItem('auth_isLogin', JSON.stringify(isLogin));
    }, [isLogin]);

    useEffect(() => {
        sessionStorage.setItem('auth_authMode', JSON.stringify(authMode));
    }, [authMode]);

    useEffect(() => {
        sessionStorage.setItem('auth_emailLoginData', JSON.stringify(emailLoginData));
    }, [emailLoginData]);

    useEffect(() => {
        sessionStorage.setItem('auth_showOtp', JSON.stringify(showOtp));
    }, [showOtp]);

    const clearAuthSessionStorage = () => {
        sessionStorage.removeItem('auth_formData');
        sessionStorage.removeItem('auth_isLogin');
        sessionStorage.removeItem('auth_authMode');
        sessionStorage.removeItem('auth_emailLoginData');
        sessionStorage.removeItem('auth_showOtp');
        sessionStorage.removeItem('auth_otpExpiryTime');
    };

    useEffect(() => {
        const interval = setInterval(() => {
            setCarouselIndex((prev) => (prev + 1) % CATEGORIES.length);
        }, 3000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        let interval;
        if (timer > 0) {
            interval = setInterval(() => setTimer(t => t - 1), 1000);
        }
        return () => clearInterval(interval);
    }, [timer]);

    useEffect(() => {
        if (!showOtp) return;
        
        const savedExpiryTime = sessionStorage.getItem('auth_otpExpiryTime');
        let targetTime = savedExpiryTime ? parseInt(savedExpiryTime, 10) : 0;
        
        if (!targetTime || targetTime < Date.now()) {
            targetTime = Date.now() + 300 * 1000;
            sessionStorage.setItem('auth_otpExpiryTime', String(targetTime));
        }
        
        let hasShownExpiredToast = false;
        let interval;
        const updateTimer = () => {
            const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
            setOtpExpiryTimer(remaining);
            if (remaining === 0) {
                if (!hasShownExpiredToast) {
                    hasShownExpiredToast = true;
                    toast.error('OTP has expired. Please request a new code.');
                }
                clearInterval(interval);
            }
        };

        updateTimer();
        interval = setInterval(updateTimer, 1000);
        return () => clearInterval(interval);
    }, [showOtp, otpRequestId]);

    useEffect(() => {
        // Trap hardware back button (especially for Flutter WebView APK)
        if (!window.history.state?.isAuthTrap) {
            window.history.pushState({ isAuthTrap: true }, document.title, window.location.href);
        }

        const handlePopState = (e) => {
            if (showOtp) {
                setShowOtp(false);
                // Keep the back button trapped so next back goes to home
                window.history.pushState({ isAuthTrap: true }, document.title, window.location.href);
            } else {
                clearAuthSessionStorage();
                navigate('/', { replace: true });
            }
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [navigate, showOtp]);

    const handlePhoneChange = (e) => {
        let val = e.target.value.replace(/\D/g, '');
        if (val.length > 10 && val.startsWith('91')) {
            val = val.slice(2);
        }
        val = val.slice(0, 10);
        if (val.length > 0 && !/^[6-9]/.test(val)) {
            toast.error('Indian mobile numbers must start with 6, 7, 8, or 9');
            return;
        }
        setFormData({ ...formData, phone: val });
    };

    const handleSendOtp = async (e) => {
        e?.preventDefault();
        if (!/^[6-9]\d{9}$/.test(formData.phone)) {
            toast.error('Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9');
            return;
        }
        if (!isLogin && !agreedToTerms) {
            toast.error('Please agree to the Terms & Conditions and Privacy Policy to continue');
            return;
        }
        if (!isLogin && formData.email && !/^\S+@\S+\.\S+$/.test(formData.email)) {
            toast.error('Enter a valid email address, or leave it blank');
            return;
        }
        if (!isLogin && formData.referralCode?.trim() && referralStatus === 'invalid') {
            toast.error('Invalid referral code. Fix it or leave it blank to continue.');
            return;
        }
        setIsLoading(true);
        try {
            sessionStorage.removeItem('auth_otpExpiryTime');
            if (isLogin) {
                await customerApi.sendLoginOtp({ phone: formData.phone });
            } else {
                await customerApi.sendSignupOtp({
                    name: formData.name,
                    phone: formData.phone,
                    email: formData.email.trim(),
                    agreedToTerms,
                });
            }
            setShowOtp(true);
            setTimer(30);
            setOtpExpiryTimer(300);
            setOtpRequestId((id) => id + 1);
            toast.success('OTP sent!');
        } catch (error) {
            const apiMessage = error?.response?.data?.message;
            toast.error(apiMessage || 'Failed to send OTP');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSendEmailOtp = async (e) => {
        e?.preventDefault();
        if (!emailLoginData.email || !/^\S+@\S+\.\S+$/.test(emailLoginData.email)) {
            toast.error('Enter a valid email address');
            return;
        }
        setIsEmailLoading(true);
        try {
            sessionStorage.removeItem('auth_otpExpiryTime');
            await customerApi.sendLoginOtpEmail({ email: emailLoginData.email.trim().toLowerCase() });
            setShowOtp(true);
            setTimer(30);
            setOtpExpiryTimer(300);
            setOtpRequestId((id) => id + 1);
            toast.success('OTP sent to your email!');
        } catch (error) {
            const apiMessage = error?.response?.data?.message;
            toast.error(apiMessage || 'Failed to send OTP');
        } finally {
            setIsEmailLoading(false);
        }
    };

    const isEmailOtpChannel = isLogin && authMode === 'email';

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        if (otpExpiryTimer <= 0) {
            toast.error('OTP has expired. Please request a new code.');
            return;
        }
        if (formData.otp.length !== 4) {
            toast.error('Enter 4-digit code');
            return;
        }
        setIsLoading(true);
        try {
            const response = isEmailOtpChannel
                ? await customerApi.verifyLoginOtpEmail({
                    email: emailLoginData.email.trim().toLowerCase(),
                    otp: formData.otp,
                })
                : await customerApi.verifyOtp({
                    phone: formData.phone,
                    otp: formData.otp,
                    ...(formData.referralCode ? { referralCode: formData.referralCode.trim() } : {}),
                });
            const { token, customer } = response.data.result;
            login({ ...customer, token, role: 'customer' });
            clearAuthSessionStorage();
            toast.success('Successfully Logged In!');
            refreshLocation?.().catch(() => {});
            navigate('/');
        } catch (error) {
            const apiMessage = error?.response?.data?.message;
            toast.error(apiMessage || 'Invalid OTP');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen w-full relative flex flex-col items-center justify-start sm:justify-center font-['Outfit',_sans-serif] overflow-y-auto overflow-x-hidden pt-16 pb-12 px-4">

            {/* Completely independent floating back button */}
            <button
                onClick={() => {
                    clearAuthSessionStorage();
                    navigate('/');
                }}
                className="fixed sm:absolute top-3 left-3 sm:top-4 sm:left-4 z-[100] w-10 h-10 md:w-12 md:h-12 bg-white/20 sm:bg-white/10 backdrop-blur-md rounded-xl flex items-center justify-center text-white border border-white/20 shadow-[0_8px_30px_rgb(0,0,0,0.12)] hover:bg-white/20 hover:scale-105 active:scale-95 transition-all"
            >
                <ChevronLeft size={24} />
            </button>

            {/* Support access — users may need help during login/signup itself
                (OTP not arriving, account issues, etc.), before they have an
                account to unlock the normal in-app support centre. */}
            <button
                onClick={() => navigate('/support')}
                className="fixed sm:absolute top-3 right-3 sm:top-4 sm:right-4 z-[100] h-10 md:h-12 px-3 sm:px-4 bg-white/95 hover:bg-white text-slate-800 shadow-md backdrop-blur-md rounded-xl flex items-center gap-2 text-xs font-bold border border-slate-200/90 hover:scale-105 active:scale-95 transition-all"
            >
                <LifeBuoy size={18} className="text-emerald-600" /> <span>Need Help?</span>
            </button>

            {/* Dynamic Atmospheric Background */}
            <div 
                className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat transition-all duration-1000"
                style={{ backgroundImage: `url(${BgImage})` }}
            >
                <motion.div
                    animate={{ backgroundColor: activeCategory.color }}
                    transition={{ duration: 1.5 }}
                    className="absolute inset-0 opacity-80 backdrop-blur-sm"
                />
            </div>

            {/* Animated Blurred Blobs */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
                <motion.div
                    animate={{
                        backgroundColor: activeCategory.theme,
                        x: [0, 50, 0],
                        y: [0, 30, 0],
                        scale: [1, 1.2, 1]
                    }}
                    transition={{
                        backgroundColor: { duration: 1.5 },
                        x: { duration: 8, repeat: Infinity, ease: "easeInOut" },
                        y: { duration: 10, repeat: Infinity, ease: "easeInOut" },
                        scale: { duration: 12, repeat: Infinity, ease: "easeInOut" }
                    }}
                    className="absolute -top-24 -left-24 w-96 h-96 rounded-full blur-[100px] opacity-20"
                />
                <motion.div
                    animate={{
                        backgroundColor: activeCategory.theme,
                        x: [0, -40, 0],
                        y: [0, -60, 0],
                        scale: [1, 1.1, 1]
                    }}
                    transition={{
                        backgroundColor: { duration: 1.5 },
                        x: { duration: 9, repeat: Infinity, ease: "easeInOut" },
                        y: { duration: 7, repeat: Infinity, ease: "easeInOut" },
                        scale: { duration: 15, repeat: Infinity, ease: "easeInOut" }
                    }}
                    className="absolute -bottom-24 -right-24 w-[500px] h-[500px] rounded-full blur-[120px] opacity-30"
                />
            </div>

            {/* Premium Centered Card Container */}
            <div className="w-full max-w-[420px] bg-white relative z-10 rounded-[36px] shadow-[0_30px_90px_-15px_rgba(0,0,0,0.18)] border border-white/60 flex flex-col overflow-hidden my-auto shrink-0 transition-colors duration-1000">

                {/* Header: Immersive Category Visuals */}
                <motion.div
                    animate={{ backgroundColor: activeCategory.theme }}
                    transition={{ duration: 1 }}
                    className="relative h-44 sm:h-48 w-full overflow-hidden shrink-0"
                >
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={carouselIndex}
                                initial={{ opacity: 0, scale: 1.1 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 1.05 }}
                                transition={{ duration: 0.8 }}
                                className="absolute inset-0"
                            >
                                <img
                                    src={activeCategory.img}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                    alt="banner"
                                />
                                <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/10 to-transparent opacity-60" style={{ backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.4), rgba(0,0,0,0.1), ${activeCategory.theme})` }} />
                            </motion.div>
                        </AnimatePresence>

                        {/* Top Branding Bar */}
                        <div className="absolute top-8 left-0 w-full px-6 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="w-10 h-10 bg-white/20 backdrop-blur-xl rounded-xl flex items-center justify-center border border-white/30 overflow-hidden p-1.5 shadow-sm">
                                    <img
                                        src={ZintoLogo}
                                        alt={`${appName} logo`}
                                        className="w-full h-full object-contain rounded-lg"
                                    />
                                </div>
                                <span className="text-white font-black tracking-tighter text-xl">{appName.toUpperCase()}</span>
                            </div>
                        </div>

                        {/* Centered App Message */}
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-8 text-white pt-10">
                            <motion.h2
                                key={carouselIndex}
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="text-2xl font-black tracking-tight leading-none mb-2"
                            >
                                {activeCategory.title.toUpperCase()} INSIDE
                            </motion.h2>
                            <p className="text-[10px] font-bold uppercase tracking-[4px] opacity-70">Everything delivered fast</p>
                        </div>

                        {/* S-Curve Divider */}
                        <div className="absolute -bottom-1 left-0 w-full leading-[0]">
                            <svg viewBox="0 0 1440 320" preserveAspectRatio="none" className="w-full h-24">
                                <path
                                    fill="#ffffff"
                                    d="M0,224L40,213.3C80,203,160,181,240,186.7C320,192,400,224,480,240C560,256,640,256,720,234.7C800,213,880,171,960,165.3C1040,160,1120,192,1200,208C1280,224,1360,224,1400,224L1440,224L1440,320L1400,320C1360,320,1280,320,1200,320C1120,320,1040,320,960,320C880,320,800,320,720,320C640,320,560,320,480,320C400,320,320,320,240,320C160,320,80,320,40,320L0,320Z"
                                />
                            </svg>
                        </div>
                    </motion.div>

                    {/* Circular Carousel Control */}
                    <div className="relative -mt-14 flex justify-center z-20">
                        <div className="w-28 h-28 rounded-full bg-white border-4 border-white shadow-[0_15px_40px_rgba(97,218,251,0.2)] flex items-center justify-center overflow-hidden transition-shadow duration-1000" style={{ boxShadow: `0 15px 40px ${activeCategory.shadow}` }}>
                            <AnimatePresence mode="wait">
                                    <motion.div
                                        key={carouselIndex}
                                        initial={{ opacity: 0, scale: 0.5, rotate: -20 }}
                                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                                        exit={{ opacity: 0, scale: 1.5, rotate: 20 }}
                                        className="w-full h-full flex items-center justify-center p-3"
                                        style={{ color: activeCategory.text }}
                                    >
                                        {faviconUrl ? (
                                            <img
                                                src={faviconUrl}
                                                alt={`${appName} favicon`}
                                                loading="lazy"
                                                className="w-full h-full object-contain rounded-xl"
                                                onError={(e) => {
                                                    e.currentTarget.style.display = 'none';
                                                }}
                                            />
                                        ) : logoUrl ? (
                                            <img
                                                src={logoUrl}
                                                alt={`${appName} logo`}
                                                loading="lazy"
                                                className="w-full h-full object-contain"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center rounded-full" style={{ backgroundColor: activeCategory.color }}>
                                                {activeCategory.icon}
                                            </div>
                                        )}
                                    </motion.div>
                            </AnimatePresence>
                        </div>
                    </div>


                    {/* Authentication Form Block */}
                    <div className="px-6 pt-6 pb-10">
                        <AnimatePresence mode="wait">
                            {!showOtp ? (
                                <motion.div
                                    key="main-form"
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    className="space-y-5"
                                >
                                    {/* App Style Tab Switcher */}
                                    <div className="flex bg-gray-50 rounded-2xl p-1.5 border border-gray-100">
                                        <button
                                            onClick={() => setIsLogin(true)}
                                            className={`flex-1 py-3 text-xs font-black uppercase tracking-widest rounded-xl transition-all ${isLogin ? 'bg-white shadow-sm' : 'text-gray-400'}`}
                                            style={{ color: isLogin ? activeCategory.theme : undefined }}
                                        >
                                            Login
                                        </button>
                                        <button
                                            onClick={() => { setIsLogin(false); setAuthMode('phone'); }}
                                            className={`flex-1 py-3 text-xs font-black uppercase tracking-widest rounded-xl transition-all ${!isLogin ? 'bg-white shadow-sm' : 'text-gray-400'}`}
                                            style={{ color: !isLogin ? activeCategory.theme : undefined }}
                                        >
                                            Sign Up
                                        </button>
                                    </div>

                                    <div className="space-y-2 text-center">
                                        <h3 className="text-xl font-black text-gray-900 tracking-tight">
                                            {isLogin ? 'Welcome Back!' : 'Create Account'}
                                        </h3>
                                        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest leading-none">
                                            OTP will be sent for verification
                                        </p>
                                    </div>

                                    {isLogin && (
                                        <button
                                            type="button"
                                            onClick={() => setAuthMode(authMode === 'phone' ? 'email' : 'phone')}
                                            className="w-full text-center text-[11px] font-black uppercase tracking-widest hover:underline"
                                            style={{ color: activeCategory.theme }}
                                        >
                                            {authMode === 'phone' ? 'Login with Email instead' : 'Login with Mobile OTP instead'}
                                        </button>
                                    )}

                                    {isLogin && authMode === 'email' ? (
                                        <form onSubmit={handleSendEmailOtp} className="space-y-4">
                                            <div className="relative group">
                                                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300">
                                                    <Mail size={18} />
                                                </div>
                                                <input
                                                    required
                                                    type="email"
                                                    name="email"
                                                    placeholder="Email address"
                                                    value={emailLoginData.email}
                                                    className="w-full bg-gray-50 border border-gray-100 rounded-2xl pl-12 pr-4 py-4 text-sm font-bold text-gray-800 outline-none focus:bg-white transition-all"
                                                    onChange={(e) => setEmailLoginData({ ...emailLoginData, email: e.target.value })}
                                                    onFocus={(e) => e.target.style.borderColor = activeCategory.theme}
                                                    onBlur={(e) => e.target.style.borderColor = '#F3F4F6'}
                                                />
                                            </div>
                                            <button
                                                type="submit"
                                                disabled={isEmailLoading}
                                                className="w-full text-white py-5 rounded-[24px] text-xs font-black tracking-[4px] flex items-center justify-center gap-3 active:scale-95 transition-all uppercase disabled:opacity-50"
                                                style={{ backgroundColor: activeCategory.theme, boxShadow: `0 20px 40px ${activeCategory.shadow}` }}
                                            >
                                                {isEmailLoading ? 'Sending OTP...' : 'Send OTP'}
                                                <ChevronRight size={18} />
                                            </button>
                                        </form>
                                    ) : (
                                    <form onSubmit={handleSendOtp} className="space-y-4">
                                        {!isLogin && (
                                            <div className="relative group">
                                                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 transition-colors" style={{ color: 'inherit' }}>
                                                    <User size={18} className="group-focus-within:text-[var(--theme-color)]" style={{ color: 'inherit' }} />
                                                </div>
                                                <input
                                                    required
                                                    name="name"
                                                    placeholder="Full Name"
                                                    value={formData.name}
                                                    className="w-full bg-gray-50 border border-gray-105 rounded-2xl pl-12 pr-4 py-4 text-sm font-bold text-gray-800 outline-none focus:bg-white transition-all"
                                                    style={{ '--theme-color': activeCategory.theme }}
                                                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                                    onFocus={(e) => e.target.style.borderColor = activeCategory.theme}
                                                    onBlur={(e) => e.target.style.borderColor = '#F3F4F6'}
                                                />
                                            </div>
                                        )}
                                        <div className="relative group">
                                            <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 transition-colors">
                                                <Phone size={18} />
                                            </div>
                                            <div className="absolute left-11 top-1/2 -translate-y-1/2 font-black text-sm text-gray-400 border-r border-gray-200 pr-2">
                                                +91
                                            </div>
                                            <input
                                                required
                                                name="phone"
                                                placeholder="Mobile Number"
                                                value={formData.phone}
                                                className="w-full bg-gray-50 border border-gray-105 rounded-2xl pl-20 pr-4 py-4 text-sm font-bold text-gray-805 outline-none focus:bg-white transition-all"
                                                onChange={handlePhoneChange}
                                                onFocus={(e) => e.target.style.borderColor = activeCategory.theme}
                                                onBlur={(e) => e.target.style.borderColor = '#F3F4F6'}
                                            />
                                        </div>

                                        {!isLogin && (
                                            <div className="space-y-1.5">
                                                <div className="relative group">
                                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300">
                                                        <Mail size={18} />
                                                    </div>
                                                    <input
                                                        type="email"
                                                        name="email"
                                                        placeholder="Email (optional)"
                                                        value={formData.email}
                                                        className="w-full bg-gray-50 border border-gray-100 rounded-2xl pl-12 pr-4 py-4 text-sm font-bold text-gray-800 outline-none focus:bg-white transition-all"
                                                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                        onFocus={(e) => e.target.style.borderColor = activeCategory.theme}
                                                        onBlur={(e) => e.target.style.borderColor = '#F3F4F6'}
                                                    />
                                                </div>
                                                <p className="text-[10px] font-bold text-gray-400 px-1">For order receipts and updates.</p>
                                            </div>
                                        )}

                                        {!isLogin && (
                                            <div className="space-y-1.5">
                                                <div className="relative group">
                                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300">
                                                        <Gift size={18} />
                                                    </div>
                                                    <input
                                                        name="referralCode"
                                                        placeholder="Referral Code (optional)"
                                                        value={formData.referralCode || ''}
                                                        className={cn(
                                                            "w-full bg-gray-50 border rounded-2xl pl-12 pr-11 py-4 text-sm font-bold text-gray-800 outline-none focus:bg-white transition-all uppercase",
                                                            referralStatus === 'invalid' ? "border-red-300" : "border-gray-100"
                                                        )}
                                                        onChange={(e) => setFormData({ ...formData, referralCode: e.target.value.toUpperCase() })}
                                                        onFocus={(e) => { if (referralStatus !== 'invalid') e.target.style.borderColor = activeCategory.theme; }}
                                                        onBlur={(e) => { if (referralStatus !== 'invalid') e.target.style.borderColor = '#F3F4F6'; }}
                                                    />
                                                    <div className="absolute right-4 top-1/2 -translate-y-1/2">
                                                        {referralStatus === 'checking' && <Loader2 size={18} className="text-gray-300 animate-spin" />}
                                                        {referralStatus === 'valid' && <CheckCircle2 size={18} className="text-emerald-500" />}
                                                        {referralStatus === 'invalid' && <XCircle size={18} className="text-red-500" />}
                                                    </div>
                                                </div>
                                                {referralStatus === 'invalid' && (
                                                    <p className="text-[10px] font-bold text-red-500 px-1">This referral code doesn't exist. Check it or leave it blank.</p>
                                                )}
                                                {referralStatus === 'valid' && (
                                                    <p className="text-[10px] font-bold text-emerald-600 px-1">
                                                        {referrerName ? `Valid code from ${referrerName}` : 'Valid referral code'}
                                                    </p>
                                                )}
                                            </div>
                                        )}

                                        {!isLogin && (
                                            <div className="flex items-start gap-2.5 px-1">
                                                <input
                                                    type="checkbox"
                                                    id="agree-terms"
                                                    checked={agreedToTerms}
                                                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                                                    className="mt-0.5 h-4 w-4 rounded border-gray-300 focus:ring-0 cursor-pointer"
                                                    style={{ accentColor: activeCategory.theme }}
                                                />
                                                <label htmlFor="agree-terms" className="text-[11px] text-gray-500 font-semibold leading-snug cursor-pointer">
                                                    I agree to the{' '}
                                                    <button type="button" onClick={() => navigate('/terms')} className="font-black hover:underline" style={{ color: activeCategory.theme }}>
                                                        Terms & Conditions
                                                    </button>{' '}
                                                    and{' '}
                                                    <button type="button" onClick={() => navigate('/privacy-policy')} className="font-black hover:underline" style={{ color: activeCategory.theme }}>
                                                        Privacy Policy
                                                    </button>
                                                </label>
                                            </div>
                                        )}

                                        <button
                                            type="submit"
                                            disabled={isLoading || (!isLogin && !agreedToTerms)}
                                            className="w-full text-white py-5 rounded-[24px] text-xs font-black tracking-[4px] flex items-center justify-center gap-3 active:scale-95 transition-all uppercase disabled:opacity-50"
                                            style={{ backgroundColor: activeCategory.theme, boxShadow: `0 20px 40px ${activeCategory.shadow}` }}
                                        >
                                            {isLoading ? 'Verifying...' : 'Continue'}
                                            <ChevronRight size={18} />
                                        </button>
                                    </form>
                                    )}

                                    {/* Legal Agreement Footer — only shown on login, where there's no signup checkbox covering this already */}
                                    {isLogin && (
                                        <div className="pt-2 flex flex-col items-center gap-1">
                                            <p className="text-[9px] text-gray-400 font-bold uppercase tracking-widest text-center">
                                                By continuing, you agree to our
                                            </p>
                                            <div className="flex items-center gap-1.5 underline decoration-gray-200 underline-offset-4">
                                                <button
                                                    onClick={() => navigate('/terms')}
                                                    className="text-[10px] font-black uppercase tracking-widest hover:text-gray-900 transition-colors"
                                                    style={{ color: activeCategory.theme }}
                                                >
                                                    Terms & Condition
                                                </button>
                                                <span className="text-[8px] text-gray-300">•</span>
                                                <button
                                                    onClick={() => navigate('/privacy-policy')}
                                                    className="text-[10px] font-black uppercase tracking-widest hover:text-gray-900 transition-colors"
                                                    style={{ color: activeCategory.theme }}
                                                >
                                                    Privacy Policy
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </motion.div>
                            ) : (
                                <motion.div
                                    key="otp-view"
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    className="space-y-10"
                                >
                                    <div className="flex items-center gap-4">
                                        <button
                                            onClick={() => setShowOtp(false)}
                                            className="w-10 h-10 bg-gray-50 border border-gray-100 rounded-full flex items-center justify-center text-gray-400"
                                        >
                                            <ChevronLeft size={20} />
                                        </button>
                                        <div>
                                            <h3 className="text-xl font-black text-gray-900 tracking-tight">Verify Device</h3>
                                            <p className="text-[10px] font-black tracking-widest text-gray-400 uppercase">
                                                {isEmailOtpChannel ? emailLoginData.email : `+91 ${formData.phone}`}
                                            </p>
                                        </div>
                                    </div>

                                    <form onSubmit={handleVerifyOtp} className="space-y-10">
                                        <div className="flex justify-between gap-3 px-1">
                                            {[...Array(4)].map((_, i) => (
                                                <input
                                                    key={i}
                                                    type="tel"
                                                    maxLength={1}
                                                    className="w-14 h-16 bg-white border-2 border-gray-200 rounded-3xl text-center text-2xl font-black outline-none shadow-[0_18px_45px_rgba(15,23,42,0.35)] focus:bg-white focus:border-[var(--theme-color)] focus:shadow-[0_24px_65px_rgba(15,23,42,0.55)] transition-all"
                                                    style={{ color: activeCategory.theme }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Backspace' && !e.target.value && i > 0) {
                                                            e.target.previousElementSibling.focus();
                                                        }
                                                    }}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        if (val && i < 3) (e.target.nextElementSibling).focus();
                                                        const otpArr = formData.otp.split('');
                                                        otpArr[i] = val;
                                                        setFormData({ ...formData, otp: otpArr.join('') });
                                                    }}
                                                    onFocus={(e) => e.target.style.borderColor = activeCategory.theme}
                                                    onBlur={(e) => e.target.style.borderColor = ''}
                                                />
                                            ))}
                                        </div>

                                        <div className="space-y-4">
                                            {/* OTP Expiration countdown */}
                                            <div className="text-center text-[11px] font-bold text-gray-500">
                                                {otpExpiryTimer > 0 ? (
                                                    <span>OTP valid for: <strong className="font-black" style={{ color: activeCategory.theme }}>{Math.floor(otpExpiryTimer / 60)}:{(otpExpiryTimer % 60).toString().padStart(2, '0')}</strong></span>
                                                ) : (
                                                    <span className="text-red-500 font-black uppercase tracking-wider">OTP Expired!</span>
                                                )}
                                            </div>

                                            <button
                                                type="submit"
                                                disabled={isLoading || otpExpiryTimer <= 0}
                                                className="w-full bg-gray-900 text-white py-5 rounded-[24px] text-xs font-black tracking-[4px] shadow-2xl flex items-center justify-center gap-3 uppercase active:scale-95 transition-all disabled:opacity-50"
                                            >
                                                {isLoading ? 'Authenticating...' : `Enter ${appName}`}
                                            </button>
                                            <div className="flex justify-center">
                                                <button
                                                    type="button"
                                                    disabled={timer > 0}
                                                    onClick={isEmailOtpChannel ? handleSendEmailOtp : handleSendOtp}
                                                    className={`text-[11px] font-black uppercase tracking-widest ${timer > 0 ? 'text-gray-500' : 'underline'}`}
                                                    style={{ color: timer > 0 ? undefined : activeCategory.theme }}
                                                >
                                                    {timer > 0 ? (
                                                        <>
                                                            Resend Code in {timer}
                                                            <span className="normal-case">s</span>
                                                        </>
                                                    ) : (
                                                        'Resend Now'
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    </form>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
            </div>

            {/* Desktop Message */}
            <div className="hidden md:block absolute bottom-10 right-10 text-white/20 text-xs font-bold uppercase tracking-[4px]">
                Adaptive Theme Simulator
            </div>
        </div>
    );
};

export default CustomerAuth;


