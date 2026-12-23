import mongoose from "mongoose";
import { nextEntityCode } from "../utils/codeGenerator.js";

const catalogBundleSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    headerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
      index: true,
    },
    headerIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
    }],
    subcategoryIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
    }],
    childBundleIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "CatalogBundle",
    }],
    catalogProductIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "CatalogProduct",
    }],
    description: {
      type: String,
      trim: true,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
    },
  },
  { timestamps: true },
);

catalogBundleSchema.index({ headerId: 1, isActive: 1 });
catalogBundleSchema.index({ headerIds: 1, isActive: 1 });
catalogBundleSchema.index({ subcategoryIds: 1, isActive: 1 });
catalogBundleSchema.index({ childBundleIds: 1 });

catalogBundleSchema.pre("save", async function () {
  if (!this.code) {
    this.code = await nextEntityCode("catalogBundle");
  }
});

export default mongoose.model("CatalogBundle", catalogBundleSchema);
