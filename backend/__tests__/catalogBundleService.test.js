import { jest } from "@jest/globals";

const mockCategoryFind = jest.fn();
const mockCategoryFindOne = jest.fn();
const mockCatalogBundleFind = jest.fn();
const mockCatalogBundleFindOne = jest.fn();
const mockCatalogBundleFindById = jest.fn();
const mockCatalogBundleCreate = jest.fn();
const mockCatalogBundleUpdateOne = jest.fn();
const mockCatalogBundleUpdateMany = jest.fn();
const mockCatalogBundleFindByIdAndDelete = jest.fn();
const mockStoreBundleImportFind = jest.fn();
const mockStoreBundleImportFindOne = jest.fn();
const mockStoreBundleImportCreate = jest.fn();
const mockStoreBundleImportDeleteMany = jest.fn();
const mockStoreFindById = jest.fn();
const mockCatalogProductFind = jest.fn();
const mockProductFindOne = jest.fn();
const mockProductCountDocuments = jest.fn();
const mockCreateProductFromCatalog = jest.fn();
const mockAssertCanAddProduct = jest.fn();

jest.unstable_mockModule("../app/models/category.js", () => ({
  default: { find: mockCategoryFind, findOne: mockCategoryFindOne },
}));

jest.unstable_mockModule("../app/models/catalogBundle.js", () => ({
  default: {
    find: mockCatalogBundleFind,
    findOne: mockCatalogBundleFindOne,
    findById: mockCatalogBundleFindById,
    create: mockCatalogBundleCreate,
    updateOne: mockCatalogBundleUpdateOne,
    updateMany: mockCatalogBundleUpdateMany,
    findByIdAndDelete: mockCatalogBundleFindByIdAndDelete,
  },
}));

jest.unstable_mockModule("../app/models/storeBundleImport.js", () => ({
  default: {
    find: mockStoreBundleImportFind,
    findOne: mockStoreBundleImportFindOne,
    create: mockStoreBundleImportCreate,
    deleteMany: mockStoreBundleImportDeleteMany,
  },
}));

jest.unstable_mockModule("../app/models/store.js", () => ({
  default: { findById: mockStoreFindById },
}));

jest.unstable_mockModule("../app/models/catalogProduct.js", () => ({
  default: { find: mockCatalogProductFind },
}));

jest.unstable_mockModule("../app/models/product.js", () => ({
  default: { findOne: mockProductFindOne, countDocuments: mockProductCountDocuments },
}));

jest.unstable_mockModule("../app/services/subscriptionService.js", () => ({
  assertCanAddProduct: mockAssertCanAddProduct,
}));

jest.unstable_mockModule("../app/services/catalogClaimService.js", () => ({
  createProductFromCatalog: mockCreateProductFromCatalog,
}));

jest.unstable_mockModule("../app/services/entityNameCache.js", () => ({
  resolveCategoryName: jest.fn(async () => "Grocery"),
}));

jest.unstable_mockModule("../app/services/cacheService.js", () => ({
  invalidate: jest.fn(),
  buildKey: jest.fn((...parts) => parts.join(":")),
}));

const {
  resolveStoreHeaderIds,
  createCatalogBundle,
  updateCatalogBundle,
  getAvailableBundlesForStore,
  importBundlesForStore,
  deleteCatalogBundle,
} = await import("../app/services/catalogBundleService.js");

function mockStoreDoc(doc) {
  mockStoreFindById.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(doc),
    }),
  });
}

describe("catalogBundleService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProductCountDocuments.mockResolvedValue(0);
  });

  it("resolveStoreHeaderIds maps store category names to header docs", async () => {
    mockCategoryFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ _id: "header-1", name: "Grocery" }]),
    });

    const headers = await resolveStoreHeaderIds({
      categories: ["Grocery"],
    });

    expect(headers).toHaveLength(1);
    expect(String(headers[0]._id)).toBe("header-1");
  });

  it("permanently deletes a bundle and its import tracking records", async () => {
    mockCatalogBundleFindByIdAndDelete.mockResolvedValue({
      _id: "bundle-1",
      name: "Grocery Starter",
    });
    mockStoreBundleImportDeleteMany.mockResolvedValue({ deletedCount: 2 });

    const result = await deleteCatalogBundle("bundle-1");

    expect(mockCatalogBundleFindByIdAndDelete).toHaveBeenCalledWith("bundle-1");
    expect(mockStoreBundleImportDeleteMany).toHaveBeenCalledWith({ bundleId: "bundle-1" });
    expect(result).toEqual({
      id: "bundle-1",
      name: "Grocery Starter",
      deleted: true,
    });
  });

  it("getAvailableBundlesForStore excludes already imported bundles", async () => {
    mockStoreDoc({
      _id: "store-1",
      categories: ["Grocery"],
      isVerified: true,
      applicationStatus: "approved",
    });
    mockCategoryFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ _id: "header-1", name: "Grocery" }]),
    });
    mockCatalogBundleFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        {
          _id: "bundle-1",
          name: "Grocery Starter",
          headerId: "header-1",
          catalogProductIds: ["cat-1"],
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]),
    });
    mockStoreBundleImportFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ bundleId: "bundle-2" }]),
    });
    mockStoreBundleImportFindOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });

    const result = await getAvailableBundlesForStore("store-1");

    expect(result.bundles).toHaveLength(1);
    expect(result.bundles[0].id).toBe("bundle-1");
  });

  it("importBundlesForStore creates draft products and records import", async () => {
    mockStoreDoc({
      _id: "store-1",
      categories: ["Grocery"],
      isVerified: true,
      applicationStatus: "approved",
    });
    mockCategoryFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ _id: "header-1", name: "Grocery" }]),
    });
    mockCatalogBundleFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        {
          _id: "bundle-1",
          name: "Grocery Starter",
          headerId: "header-1",
          catalogProductIds: ["cat-1"],
          isActive: true,
        },
      ]),
    });
    mockStoreBundleImportFindOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });
    mockCatalogProductFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        {
          _id: "cat-1",
          name: "Apple",
          status: "active",
          headerId: "header-1",
          categoryId: "c-1",
          subcategoryId: "s-1",
        },
      ]),
    });
    mockProductFindOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });
    mockCreateProductFromCatalog.mockResolvedValue({ _id: "prod-1" });
    mockStoreBundleImportCreate.mockResolvedValue({});

    const result = await importBundlesForStore({
      storeId: "store-1",
      bundleIds: ["bundle-1"],
      accountId: "owner-1",
    });

    expect(result.imported).toBe(1);
    expect(mockCreateProductFromCatalog).toHaveBeenCalledWith(
      expect.objectContaining({
        importSource: "bundle_import",
        isPublished: false,
        status: "inactive",
      }),
    );
    expect(mockStoreBundleImportCreate).toHaveBeenCalled();
    expect(mockAssertCanAddProduct).toHaveBeenCalledWith("store-1", 1);
  });

  it("rejects the whole bundle before creating products when the plan limit is exceeded", async () => {
    mockStoreDoc({
      _id: "store-1",
      categories: ["Grocery"],
      isVerified: true,
      applicationStatus: "approved",
    });
    mockCategoryFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ _id: "header-1", name: "Grocery" }]),
    });
    mockCatalogBundleFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{
        _id: "bundle-1",
        name: "Large bundle",
        headerId: "header-1",
        catalogProductIds: ["cat-1", "cat-2", "cat-3"],
        isActive: true,
      }]),
    });
    mockStoreBundleImportFindOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mockAssertCanAddProduct.mockRejectedValueOnce(
      Object.assign(new Error("Product limit reached for this shop (2)."), { statusCode: 403 }),
    );

    await expect(importBundlesForStore({
      storeId: "store-1",
      bundleIds: ["bundle-1"],
      accountId: "owner-1",
    })).rejects.toThrow("Product limit reached");
    expect(mockCreateProductFromCatalog).not.toHaveBeenCalled();
    expect(mockStoreBundleImportCreate).not.toHaveBeenCalled();
  });

  it("createCatalogBundle supports multiple subcategories across headers and derives headerIds", async () => {
    mockCatalogProductFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        { _id: "prod-1", headerId: "header-1", subcategoryId: "sub-1" },
        { _id: "prod-2", headerId: "header-2", subcategoryId: "sub-2" },
      ]),
    });
    mockCategoryFind
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue([
          { _id: "sub-1", type: "subcategory", parentId: "cat-1" },
          { _id: "sub-2", type: "subcategory", parentId: "cat-2" },
        ]),
      })
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue([
          { _id: "cat-1", parentId: "header-1" },
          { _id: "cat-2", parentId: "header-2" },
        ]),
      });

    mockCatalogBundleCreate.mockImplementation(async (doc) => ({
      ...doc,
      _id: "bundle-multi",
      code: "CB0001",
      createdAt: new Date(),
      updatedAt: new Date(),
      toObject() {
        return this;
      },
    }));

    const result = await createCatalogBundle({
      payload: {
        name: "Multi Subcategory Pack",
        description: "Vegetables + Snacks",
        subcategoryIds: ["sub-1", "sub-2"],
        catalogProductIds: ["prod-1", "prod-2"],
        isActive: true,
      },
      adminId: "admin-1",
    });

    expect(mockCatalogBundleCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Multi Subcategory Pack",
        headerId: "header-1",
        headerIds: ["header-1", "header-2"],
        subcategoryIds: ["sub-1", "sub-2"],
        catalogProductIds: ["prod-1", "prod-2"],
      }),
    );
    expect(result.subcategoryIds).toEqual(["sub-1", "sub-2"]);
    expect(result.headerIds).toEqual(["header-1", "header-2"]);
  });

  it("createCatalogBundle rejects products outside the selected subcategories", async () => {
    mockCatalogProductFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        { _id: "prod-1", headerId: "header-1", subcategoryId: "sub-other" },
      ]),
    });
    mockCategoryFind.mockReturnValueOnce({
      lean: jest.fn().mockResolvedValue([
        { _id: "sub-1", type: "subcategory", parentId: "cat-1" },
      ]),
    });

    await expect(createCatalogBundle({
      payload: {
        name: "Bad Pack",
        subcategoryIds: ["sub-1"],
        catalogProductIds: ["prod-1"],
      },
      adminId: "admin-1",
    })).rejects.toThrow("All catalog products must belong to the selected sub-categories");
    expect(mockCatalogBundleCreate).not.toHaveBeenCalled();
  });

  it("importBundlesForStore accepts multi-header bundles when one header matches the store", async () => {
    mockStoreDoc({
      _id: "store-1",
      categories: ["Grocery"],
      isVerified: true,
      applicationStatus: "approved",
    });
    mockCategoryFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([{ _id: "header-1", name: "Grocery" }]),
    });
    mockCatalogBundleFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        {
          _id: "bundle-multi",
          name: "Cross Header Pack",
          headerId: "header-2",
          headerIds: ["header-2", "header-1"],
          subcategoryIds: ["sub-1", "sub-2"],
          catalogProductIds: ["cat-1"],
          isActive: true,
        },
      ]),
    });
    mockStoreBundleImportFindOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mockCatalogProductFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        { _id: "cat-1", name: "Apple", status: "active", headerId: "header-1" },
      ]),
    });
    mockProductFindOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mockCreateProductFromCatalog.mockResolvedValue({ _id: "prod-1" });
    mockStoreBundleImportCreate.mockResolvedValue({});

    const result = await importBundlesForStore({
      storeId: "store-1",
      bundleIds: ["bundle-multi"],
      accountId: "owner-1",
    });

    expect(result.imported).toBe(1);
  });

  it("createCatalogBundle supports creating a bundle of bundles with deduplicated products and categories", async () => {
    const childDocs = [
      {
        _id: "bundle-1",
        code: "CB0001",
        name: "Fruits",
        headerId: "header-1",
        headerIds: ["header-1"],
        subcategoryIds: ["sub-1", "sub-2"],
        catalogProductIds: ["prod-1", "prod-2"],
        childBundleIds: [],
        isActive: true,
      },
      {
        _id: "bundle-2",
        code: "CB0002",
        name: "Fresh Combos",
        headerId: "header-2",
        headerIds: ["header-2"],
        subcategoryIds: ["sub-2", "sub-3"],
        catalogProductIds: ["prod-2", "prod-3"],
        childBundleIds: [],
        isActive: true,
      },
    ];

    mockCatalogBundleFind
      .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue(childDocs) })
      .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue(childDocs) });

    mockCatalogProductFind.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        { _id: "prod-1" },
        { _id: "prod-2" },
        { _id: "prod-3" },
      ]),
    });

    mockCatalogBundleCreate.mockImplementation(async (doc) => ({
      ...doc,
      _id: "bundle-combo",
      code: "CB0003",
      createdAt: new Date(),
      updatedAt: new Date(),
      toObject() {
        return this;
      },
    }));

    const result = await createCatalogBundle({
      payload: {
        name: "Master Grocery Pack",
        description: "Fruits + Fresh Combos",
        childBundleIds: ["bundle-1", "bundle-2"],
        isActive: true,
      },
      adminId: "admin-1",
    });

    expect(mockCatalogBundleCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Master Grocery Pack",
        headerId: "header-1",
        headerIds: ["header-1", "header-2"],
        subcategoryIds: ["sub-1", "sub-2", "sub-3"],
        childBundleIds: ["bundle-1", "bundle-2"],
        catalogProductIds: ["prod-1", "prod-2", "prod-3"],
      }),
    );
    expect(result.isComposite).toBe(true);
    expect(result.childBundleCount).toBe(2);
    expect(result.childBundles).toHaveLength(2);
    expect(result.productCount).toBe(3);
  });

  it("rejects nested bundle of bundles when a selected child bundle is itself composite", async () => {
    mockCatalogBundleFind.mockReturnValueOnce({
      lean: jest.fn().mockResolvedValue([
        {
          _id: "bundle-combo",
          name: "Existing Combo",
          childBundleIds: ["bundle-1"],
          catalogProductIds: ["prod-1"],
        },
      ]),
    });

    await expect(createCatalogBundle({
      payload: {
        name: "Nested Combo",
        childBundleIds: ["bundle-combo"],
      },
      adminId: "admin-1",
    })).rejects.toThrow("Nested bundle of bundles is not supported");
    expect(mockCatalogBundleCreate).not.toHaveBeenCalled();
  });

  it("rejects updating a bundle to contain itself", async () => {
    mockCatalogBundleFindById.mockResolvedValue({
      _id: "bundle-1",
      name: "Fruits",
      childBundleIds: [],
      subcategoryIds: ["sub-1"],
      catalogProductIds: ["prod-1"],
    });

    await expect(updateCatalogBundle("bundle-1", {
      childBundleIds: ["bundle-1"],
    })).rejects.toThrow("A bundle cannot contain itself");
  });
});
