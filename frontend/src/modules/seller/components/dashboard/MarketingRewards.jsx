import React from "react";
import { useNavigate } from "react-router-dom";
import { Gift, TicketPercent, UserPlus2, Megaphone, Gauge } from "lucide-react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { inr, IconChip, ViewAllLink } from "@shared/components/dashboard/common";

const Row = ({ icon, chip, label, value }) => (
  <div className="flex items-center gap-3">
    <IconChip icon={icon} className={chip} />
    <span className="text-xs text-slate-600 flex-1 min-w-0 truncate">{label}</span>
    <span className="text-sm font-semibold text-slate-900">{value}</span>
  </div>
);

const MarketingRewards = ({ marketing }) => {
  const navigate = useNavigate();
  if (!marketing) return null;
  const m = marketing;

  return (
    <Card
      title="Marketing & Rewards"
      subtitle="This Month"
      headerAction={<ViewAllLink onClick={() => navigate("/seller/coupons")} />}
     
    >
      <div className="space-y-1">
        <Row
          icon={Gift}
          chip="bg-slate-100 text-slate-500"
          label="Cashback Issued"
          value={inr(m.cashbackIssued)}
        />
        <Row
          icon={TicketPercent}
          chip="bg-slate-100 text-slate-500"
          label="Coupons Redeemed"
          value={inr(m.couponsRedeemed)}
        />
        <Row
          icon={UserPlus2}
          chip="bg-slate-100 text-slate-500"
          label="Referral Success"
          value={m.referralSuccess}
        />
        <Row
          icon={Megaphone}
          chip="bg-slate-100 text-slate-500"
          label="Campaign Sales"
          value={inr(m.campaignSales)}
        />
        <div className="pt-2 border-t border-slate-100">
          <Row
            icon={Gauge}
            chip="bg-primary/10 text-primary"
            label="ROI"
            value={m.roi === null || m.roi === undefined ? "—" : `${m.roi}x`}
          />
        </div>
      </div>
    </Card>
  );
};

export default MarketingRewards;
