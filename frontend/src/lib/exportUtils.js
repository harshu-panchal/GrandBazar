// One CSV cell. Text starting like a formula is prefixed with ' so Excel shows
// it instead of running it (names and addresses are user input); plain signed
// numbers and percentages are left alone.
export const csvCell = (value) => {
    let cell = String(value ?? "");
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(cell) && !/^[+-]?\d+(\.\d+)?%?$/.test(cell)) {
        cell = `'${cell}`;
    }
    return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
};

export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(",")).join("\n");

/** Downloads already-built CSV text (BOM added so Excel reads UTF-8). */
export const downloadCsvText = (csv, fileName) => {
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};

/**
 * Collects every page of a paginated list endpoint, so an export isn't limited
 * to the page on screen. `fetchPage(page, limit)` returns the axios response.
 */
export const fetchAllPages = async (fetchPage) => {
    const byId = new Map(); // a new order arriving mid-export shifts pages and repeats a row
    for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
        const result = (await fetchPage(page, 100)).data?.result || {};
        (result.items || []).forEach((item) => byId.set(item._id ?? item, item));
        totalPages = result.totalPages || 1;
    }
    return [...byId.values()];
};

/**
 * Exports data to a CSV file and triggers a browser download.
 * @param {Array} data - Array of objects to export.
 * @param {string} fileName - Name of the file (without extension).
 * @param {Object} headersMap - Optional mapping of keys to header labels (e.g., { id: "Transaction ID" }).
 */
export const exportToCSV = (data, fileName, headersMap = null) => {
    if (!data || !data.length) return;
    const keys = Object.keys(data[0]);
    const csv = toCsv([
        keys.map((key) => headersMap?.[key] || key),
        ...data.map((item) => keys.map((key) => item[key])),
    ]);
    downloadCsvText(csv, `${fileName}_${new Date().toISOString().split("T")[0]}.csv`);
};
