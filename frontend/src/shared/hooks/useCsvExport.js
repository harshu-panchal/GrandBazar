import { useState } from "react";
import { toast } from "sonner";
import { downloadCsvText, toCsv } from "@/lib/exportUtils";

export const exportDate = (value) => {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleString("en-IN") : "";
};

// `columns` is [[header, row => value], ...]; `getRows` loads everything to export.
export default function useCsvExport() {
  const [isExporting, setIsExporting] = useState(false);

  const exportCsv = async (fileName, columns, getRows) => {
    setIsExporting(true);
    try {
      const rows = await getRows();
      if (!rows.length) {
        toast.info("Nothing to export");
        return;
      }
      const csv = toCsv([
        columns.map(([header]) => header),
        ...rows.map((row) => columns.map(([, value]) => value(row))),
      ]);
      downloadCsvText(csv, `${fileName}_${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success(`Exported ${rows.length} row(s)`);
    } catch (error) {
      console.error("Export failed:", error);
      toast.error(error?.response?.data?.message || "Export failed");
    } finally {
      setIsExporting(false);
    }
  };

  return { isExporting, exportCsv };
}
