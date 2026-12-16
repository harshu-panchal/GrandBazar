import React from "react";
import { Sparkles, AlertTriangle, AlertCircle, Info } from "lucide-react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { cn } from "@/lib/utils";

const SEVERITY_ICON = {
  critical: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

const SEVERITY_TEXT = {
  critical: "text-red-500",
  warning: "text-amber-600",
  info: "text-sky-600",
};

const AiInsights = ({ aiInsights }) => {
  const list = aiInsights || [];

  return (
    <Card
      title="AI Insights & Recommendations"
      subtitle="Rule-based suggestions"
      headerAction={<Sparkles className="h-4 w-4 text-primary" />}
     
      className="h-full"
    >
      {list.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6">No insights yet</p>
      ) : (
        <ul className="space-y-1">
          {list.map((item, i) => {
            const Icon = SEVERITY_ICON[item.severity] || Info;
            return (
              <li
                key={`${item.message}-${i}`}
                className="flex items-start gap-2"
              >
                <Icon className={cn("h-4 w-4 mt-0.5 shrink-0", SEVERITY_TEXT[item.severity] || SEVERITY_TEXT.info)} />
                <p className="text-xs text-slate-700 leading-snug">{item.message}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

export default AiInsights;
