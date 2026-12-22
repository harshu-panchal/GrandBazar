import React, { useRef, useState } from "react";
import { Upload, X, FileSpreadsheet, CheckCircle2, AlertTriangle, Download } from "lucide-react";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";

/**
 * Reusable Excel bulk-upload modal for raw category creation
 * (Header ID / Header Category / Main ID / Main Category / Subcategory ID / Subcategory).
 */
const CategoryBulkUploadModal = ({ open, onClose, onSuccess }) => {
  const [file, setFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloadingSample, setIsDownloadingSample] = useState(false);
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);

  if (!open) return null;

  const handleClose = () => {
    if (isUploading) return;
    setFile(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
    onClose();
  };

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    if (!/\.xlsx$/i.test(picked.name)) {
      toast.error("Please select an .xlsx Excel file");
      return;
    }
    setFile(picked);
    setResult(null);
  };

  const handleDownloadSample = async () => {
    setIsDownloadingSample(true);
    try {
      const res = await adminApi.downloadCategorySample();
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "zinto-categories-sample.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to download sample Excel");
    } finally {
      setIsDownloadingSample(false);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      toast.error("Please choose an Excel (.xlsx) file first");
      return;
    }
    setIsUploading(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const res = await adminApi.bulkUploadCategories(data);
      const payload = res.data?.result || {};
      setResult(payload);
      toast.success(res.data?.message || "Categories imported successfully");
      onSuccess?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Bulk category upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-brand-600" />
            <h2 className="text-lg font-bold text-gray-900">Bulk Category Upload</h2>
          </div>
          <button
            onClick={handleClose}
            disabled={isUploading}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-gray-600 leading-relaxed">
            Upload an <span className="font-semibold">.xlsx</span> workbook (such as{" "}
            <span className="font-mono">zinto-product-categories.xlsx</span>) with columns:{" "}
            <span className="font-semibold">
              Header ID, Header Category, Main ID, Main Category, Subcategory ID, Subcategory
            </span>
            . Raw categories are created with their unique IDs so you can edit images, rates, and
            GST later.
          </p>

          <div
            onClick={() => !isUploading && inputRef.current?.click()}
            className="border-2 border-dashed border-gray-300 hover:border-brand-500 rounded-xl p-6 text-center cursor-pointer transition-colors bg-gray-50/60"
          >
            <Upload className="w-8 h-8 text-gray-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-gray-800">
              {file ? file.name : "Click to select .xlsx file"}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {file ? `${(file.size / 1024).toFixed(1)} KB` : "Only .xlsx files are supported"}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4" />
                Import Summary
              </div>
              <div className="grid grid-cols-3 gap-2 text-gray-700">
                <div className="bg-white rounded-lg p-2 border border-emerald-100">
                  <div className="text-[11px] text-gray-500">Headers</div>
                  <div className="font-bold">
                    +{result.created?.header || 0} / ↻{result.updated?.header || 0}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-emerald-100">
                  <div className="text-[11px] text-gray-500">Main</div>
                  <div className="font-bold">
                    +{result.created?.category || 0} / ↻{result.updated?.category || 0}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-emerald-100">
                  <div className="text-[11px] text-gray-500">Subcategories</div>
                  <div className="font-bold">
                    +{result.created?.subcategory || 0} / ↻{result.updated?.subcategory || 0}
                  </div>
                </div>
              </div>
              {Array.isArray(result.errors) && result.errors.length > 0 && (
                <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-amber-900">
                  <div className="flex items-center gap-1 font-semibold mb-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {result.errors.length} warning(s)
                  </div>
                  <ul className="list-disc pl-4 max-h-28 overflow-y-auto space-y-0.5">
                    {result.errors.slice(0, 20).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDownloadSample}
            disabled={isDownloadingSample || isUploading}
            className="px-3 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100 disabled:opacity-50 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            {isDownloadingSample ? "Downloading..." : "Download Sample Excel"}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={handleClose}
              disabled={isUploading}
              className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-800 disabled:opacity-50"
            >
              {result ? "Close" : "Cancel"}
            </button>
            <button
              onClick={handleUpload}
              disabled={!file || isUploading}
              className="px-4 py-2 text-sm font-medium bg-black text-white rounded-lg hover:bg-brand-700 disabled:opacity-50 flex items-center gap-2"
            >
              {isUploading && (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              )}
              {isUploading ? "Importing..." : "Upload & Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CategoryBulkUploadModal;
