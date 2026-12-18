import React from "react";
import AccountLayout from '../components/layout/AccountLayout';
import { Link } from "react-router-dom";
import ProductCard from "../components/shared/ProductCard";
import { useWishlist } from "../context/WishlistContext";
import { ChevronLeft, Heart, Trash2 } from "lucide-react";

const WishlistPage = () => {
  const {
    wishlist,
    clearWishlist,
    fetchFullWishlist,
    isFullDataFetched,
    loading,
  } = useWishlist();

  React.useEffect(() => {
    if (!isFullDataFetched) {
      fetchFullWishlist();
    }
  }, [isFullDataFetched]);

  if (loading && !isFullDataFetched) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900"></div>
      </div>
    );
  }

  return (
    <AccountLayout
      title="My Wishlist"
      subtitle={`${wishlist.length} ${wishlist.length === 1 ? "item" : "items"} saved`}
      wide
      actions={wishlist.length > 0 ? (
        <button
          onClick={clearWishlist}
          className="flex items-center gap-1.5 text-slate-600 text-xs font-semibold hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors">
          <Trash2 size={14} /> Clear
        </button>
      ) : null}
    >
      <div className="px-4 md:px-0">
        {wishlist.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {wishlist.map((product) => (
              <ProductCard 
                key={product.id || product._id} 
                product={product} 
                neutralBg={true}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-16 bg-white rounded-xl border border-slate-200">
            <div className="h-14 w-14 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Heart size={26} className="text-slate-500" strokeWidth={1.8} />
            </div>
            <h2 className="text-lg font-semibold text-slate-800 mb-1">
              No items in wishlist
            </h2>
            <p className="text-slate-500 text-sm mb-6 max-w-xs mx-auto">
              Start saving your favorite items to see them here later.
            </p>
            <Link
              to="/categories"
              className="px-6 py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition-colors">
              Explore Products
            </Link>
          </div>
        )}
      </div>
    </AccountLayout>
  );
};

export default WishlistPage;
