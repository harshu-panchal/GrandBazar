import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const STATIC_ROUTE_SEO = {
    '/categories': {
        title: 'Categories | Zinto',
        description: 'Browse grocery, fresh produce, and daily-essential categories on Zinto.',
    },
    '/stores': {
        title: 'Local Stores | Zinto',
        description: 'Explore verified nearby stores for fast local delivery on Zinto.',
    },
    '/shop-by-store': {
        title: 'Shop by Store | Zinto',
        description: 'Browse local stores and shop directly from neighborhood merchants on Zinto.',
    },
    '/about': {
        title: 'About Us | Zinto',
        description: 'Learn how Zinto connects local stores with fast doorstep delivery.',
    },
    '/terms': {
        title: 'Terms of Service | Zinto',
        description: 'Read the terms and conditions for using Zinto.',
    },
    '/privacy': {
        title: 'Privacy Policy | Zinto',
        description: 'Read how Zinto collects, uses, and protects your personal data.',
        canonicalPath: '/privacy',
    },
    '/privacy-policy': {
        title: 'Privacy Policy | Zinto',
        description: 'Read how Zinto collects, uses, and protects your personal data.',
        canonicalPath: '/privacy',
    },
    '/return-policy': {
        title: 'Return & Refund Policy | Zinto',
        description: 'Review return, replacement, and refund eligibility on Zinto.',
        canonicalPath: '/return-policy',
    },
    '/returns': {
        title: 'Return & Refund Policy | Zinto',
        description: 'Review return, replacement, and refund eligibility on Zinto.',
        canonicalPath: '/return-policy',
    },
    '/become-a-seller': {
        title: 'Become a Seller | Zinto',
        description: 'Partner with Zinto to sell groceries and daily essentials online.',
    },
    '/preorder': {
        title: 'Pre-Order Campaigns | Zinto',
        description: 'Browse upcoming pre-order deals and local campaigns on Zinto.',
    },
    '/support': {
        title: 'Customer Support | Zinto',
        description: 'Get help with your Zinto orders, deliveries, and account.',
    },
};

const NOINDEX_PREFIXES = [
    '/login',
    '/signup',
    '/seller',
    '/admin',
    '/delivery',
    '/unauthorized',
    '/cart',
    '/checkout',
    '/payment-status',
    '/pay/',
    '/track/',
    '/search',
    '/wishlist',
    '/favorite-stores',
    '/orders',
    '/transactions',
    '/reviews',
    '/refunds',
    '/addresses',
    '/settings',
    '/notifications',
    '/chat',
    '/profile',
    '/wallet',
    '/rewards',
    '/refer-and-earn',
];

function upsertMeta(name, content) {
    let node = document.head.querySelector(`meta[name="${name}"]`);
    if (!node) {
        node = document.createElement('meta');
        node.setAttribute('name', name);
        document.head.appendChild(node);
    }
    node.setAttribute('content', content);
    return node;
}

function upsertCanonical(href) {
    let node = document.head.querySelector('link[rel="canonical"]');
    if (!node) {
        node = document.createElement('link');
        node.setAttribute('rel', 'canonical');
        document.head.appendChild(node);
    }
    node.setAttribute('href', href);
    return node;
}

const DEFAULT_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
const NO_ZOOM_VIEWPORT = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';

export default function RouteMeta() {
    const { pathname } = useLocation();

    useEffect(() => {
        const normalized = pathname.toLowerCase();
        const isAdminRoute = normalized === '/admin' || normalized.startsWith('/admin/');
        document.documentElement.classList.toggle('no-mobile-zoom', !isAdminRoute);
        upsertMeta('viewport', isAdminRoute ? DEFAULT_VIEWPORT : NO_ZOOM_VIEWPORT);

        const staticEntry = STATIC_ROUTE_SEO[normalized];
        if (staticEntry) {
            document.title = staticEntry.title;
            upsertMeta('description', staticEntry.description);
            const canonical = upsertCanonical(
                `${window.location.origin}${staticEntry.canonicalPath || pathname}`,
            );
            const robots = upsertMeta('robots', 'index,follow');
            return () => {
                canonical.remove();
                robots.remove();
            };
        }

        const isNoindex = NOINDEX_PREFIXES.some(
            (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`) || (prefix.endsWith('/') && normalized.startsWith(prefix)),
        );
        if (isNoindex) {
            const robots = upsertMeta('robots', 'noindex,nofollow');
            return () => {
                robots.remove();
            };
        }

        return undefined;
    }, [pathname]);

    return null;
}
