import Product from "../../models/product.js";
import Store from "../../models/store.js";
import Category from "../../models/category.js";
import Offer from "../../models/offer.js";
import { parseSlugAndId, buildSlugAndId } from "../../utils/seoUrl.js";

function escapeHtml(value = "") {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function serializeJsonLd(payload) {
  return JSON.stringify(payload || {}).replace(/</g, "\\u003c");
}

function resolveRoute(pathname = "/") {
  const path = pathname.split("?")[0];
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return { type: "home" };
  if (parts[0] === "product" && parts[1]) return { type: "product", slugAndId: parts[1] };
  if (parts[0] === "store" && parts[1]) return { type: "store", slugAndId: parts[1] };
  if (parts[0] === "category" && parts[1]) return { type: "category", slugAndId: parts[1] };
  if (parts[0] === "offers" && parts[1]) return { type: "offer", slugAndId: parts[1] };
  if (parts[0] === "offers") return { type: "offers" };
  if (parts[0] === "discover" && parts[1] && parts[2]) {
    return { type: "discover-pincode", city: parts[1], pincode: parts[2] };
  }
  if (parts[0] === "discover" && parts[1]) return { type: "discover-city", city: parts[1] };
  if (
    ["about", "terms", "privacy", "return-policy", "stores", "categories", "become-a-seller"].includes(
      parts[0],
    )
  ) {
    return { type: parts[0] };
  }
  return { type: "generic" };
}

async function loadSeoData(route) {
  if (route.type === "product") {
    const parsed = parseSlugAndId(route.slugAndId);
    if (!parsed.valid) return null;
    const entity = await Product.findById(parsed.id).lean();
    if (!entity) return null;
    const canonical = `/product/${buildSlugAndId(entity.slug, entity._id)}`;
    const price = Number(
      entity.customerSalePrice ?? entity.customerPrice ?? entity.salePrice ?? entity.price ?? 0,
    );
    const productJsonLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: entity.name || "",
      description: entity.description || "",
      ...(entity.mainImage ? { image: [entity.mainImage] } : {}),
      ...(entity.sku ? { sku: entity.sku } : {}),
      ...(entity.brand ? { brand: { "@type": "Brand", name: entity.brand } } : {}),
      ...(price > 0
        ? {
            offers: {
              "@type": "Offer",
              priceCurrency: "INR",
              price,
              availability:
                Number(entity.stock || 0) > 0
                  ? "https://schema.org/InStock"
                  : "https://schema.org/OutOfStock",
            },
          }
        : {}),
      ...(Number(entity.reviewCount || 0) > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: Number(entity.avgRating || 0),
              reviewCount: Number(entity.reviewCount || 0),
            },
          }
        : {}),
    };
    return {
      title: `${entity.name} | Zinto`,
      description: entity.description || "Product details on Zinto",
      canonical,
      image: entity.mainImage || "",
      jsonLd: productJsonLd,
    };
  }
  if (route.type === "store") {
    const parsed = parseSlugAndId(route.slugAndId);
    if (!parsed.valid) return null;
    const entity = await Store.findById(parsed.id).lean();
    if (!entity) return null;
    const canonical = `/store/${buildSlugAndId(entity.slug, entity._id)}`;
    const storeJsonLd = {
      "@context": "https://schema.org",
      "@type": "Store",
      name: entity.shopName || "",
      ...(entity.description ? { description: entity.description } : {}),
      ...(entity.banners?.length ? { image: entity.banners.filter(Boolean) } : {}),
      address: {
        "@type": "PostalAddress",
        ...(entity.locality ? { addressLocality: entity.locality } : {}),
        ...(entity.state ? { addressRegion: entity.state } : {}),
        ...(entity.pincode ? { postalCode: entity.pincode } : {}),
        addressCountry: "IN",
      },
      ...(Number(entity.reviewCount || 0) > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: Number(entity.avgRating || 0),
              reviewCount: Number(entity.reviewCount || 0),
            },
          }
        : {}),
    };
    return {
      title: entity.seoTitle || `${entity.shopName} | Zinto`,
      description: entity.seoDescription || entity.description || "Store details on Zinto",
      canonical,
      image: entity.banners?.[0] || "",
      jsonLd: storeJsonLd,
    };
  }
  if (route.type === "category") {
    const parsed = parseSlugAndId(route.slugAndId);
    if (!parsed.valid) return null;
    const entity = await Category.findById(parsed.id).lean();
    if (!entity) return null;
    return {
      title: `${entity.name} | Zinto`,
      description: entity.description || "Category products on Zinto",
      canonical: `/category/${buildSlugAndId(entity.slug, entity._id)}`,
      image: entity.image || "",
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: entity.name || "" },
    };
  }
  if (route.type === "offers") {
    return {
      title: "Offers & Deals | Zinto",
      description: "Browse active coupons and discount offers on Zinto.",
      canonical: "/offers",
      image: "",
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: "Offers" },
    };
  }
  if (route.type === "offer") {
    const parsed = parseSlugAndId(route.slugAndId);
    if (!parsed.valid) return null;
    const entity = await Offer.findById(parsed.id).lean();
    if (!entity) return null;
    const offerSlug = String(entity.title || "offer").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      title: `${entity.title || "Offer"} | Zinto`,
      description: entity.description || "Offer details on Zinto",
      canonical: `/offers/${buildSlugAndId(offerSlug, entity._id)}`,
      image: "",
      jsonLd: { "@context": "https://schema.org", "@type": "Offer", name: entity.title || "" },
    };
  }
  if (route.type === "discover-city") {
    const cityName = route.city.replace(/-/g, " ");
    return {
      title: `Stores in ${cityName} | Zinto`,
      description: `Discover nearby stores and products in ${cityName} on Zinto.`,
      canonical: `/discover/${route.city}`,
      image: "",
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: cityName },
    };
  }
  if (route.type === "discover-pincode") {
    return {
      title: `Delivery in ${route.pincode} | Zinto`,
      description: `Discover stores serving pincode ${route.pincode} on Zinto.`,
      canonical: `/discover/${route.city}/${route.pincode}`,
      image: "",
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: route.pincode },
    };
  }
  const staticPages = {
    about: { title: "About Us | Zinto", description: "Learn how Zinto connects local stores with fast doorstep delivery." },
    terms: { title: "Terms of Service | Zinto", description: "Terms and conditions for using Zinto." },
    privacy: { title: "Privacy Policy | Zinto", description: "How Zinto collects, uses, and protects your data." },
    "return-policy": { title: "Return & Refund Policy | Zinto", description: "Return, replacement, and refund policy on Zinto." },
    stores: { title: "Local Stores | Zinto", description: "Explore verified nearby stores on Zinto." },
    categories: { title: "Categories | Zinto", description: "Browse grocery and daily-essential categories on Zinto." },
    "become-a-seller": { title: "Become a Seller | Zinto", description: "Partner with Zinto to sell groceries and essentials online." },
  };
  if (staticPages[route.type]) {
    const page = staticPages[route.type];
    return {
      title: page.title,
      description: page.description,
      canonical: `/${route.type}`,
      image: "",
      jsonLd: { "@context": "https://schema.org", "@type": "WebPage", name: page.title },
    };
  }
  return {
    title: "Zinto - Fresh Grocery Delivery",
    description: "Discover nearby stores, categories, offers, and fast doorstep delivery on Zinto.",
    canonical: "/",
    image: "",
    jsonLd: { "@context": "https://schema.org", "@type": "WebSite", name: "Zinto" },
  };
}

export async function renderSeoHtml({ pathname = "/", origin = "" }) {
  const route = resolveRoute(pathname);
  const seo = await loadSeoData(route);
  if (!seo) return null;
  const canonicalUrl = `${origin}${seo.canonical}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(seo.title)}</title>
  <meta name="description" content="${escapeHtml(seo.description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:title" content="${escapeHtml(seo.title)}" />
  <meta property="og:description" content="${escapeHtml(seo.description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  ${seo.image ? `<meta property="og:image" content="${escapeHtml(seo.image)}" />` : ""}
  <script type="application/ld+json">${serializeJsonLd(seo.jsonLd || {})}</script>
</head>
<body>
  <main>
    <h1>${escapeHtml(seo.title)}</h1>
    <p>${escapeHtml(seo.description)}</p>
    ${seo.image ? `<img src="${escapeHtml(seo.image)}" alt="${escapeHtml(seo.title)}" />` : ""}
    <p><a href="${escapeHtml(canonicalUrl)}">${escapeHtml(seo.title)}</a></p>
  </main>
</body>
</html>`;
}
