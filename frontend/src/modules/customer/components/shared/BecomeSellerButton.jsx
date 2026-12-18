import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Store } from "lucide-react";
import { cn } from "@/lib/utils";

const BecomeSellerButton = ({ className = "", fullWidth = false }) => {
  const navigate = useNavigate();

  return (
    <button
      type="button"
      onClick={() => navigate("/become-a-seller")}
      className={cn(
        "relative z-10 inline-flex items-center justify-center gap-2 rounded-xl font-semibold text-white cursor-pointer",
        "bg-brand-600 hover:bg-brand-700",
        "active:scale-[0.98] transition-colors",
        fullWidth ? "w-full py-3 text-sm" : "px-5 py-2.5 text-sm",
        className,
      )}
    >
      <Store className="h-4 w-4 shrink-0" />
      Become a seller
      <ArrowRight className="h-4 w-4 shrink-0 opacity-90" />
    </button>
  );
};

export default BecomeSellerButton;
