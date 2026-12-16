import { afterEach, describe, expect, it, vi } from "vitest";
import { collectShopifyCollectionMembership } from "../shopifyCollectionMembership";
import { loadBrandRegistry } from "../../registry/data";
import { brandToPilotSourceConfig } from "../../registry/collection/brandToCollector";

const request = vi.hoisted(() => vi.fn());
vi.mock("../http", () => ({ sleep: async () => {}, fetchJson: request }));
const config = brandToPilotSourceConfig(loadBrandRegistry().get("alexandre-birman")!)!;
const collections = ["women-shoes", "sandals"].map(handle =>
  ({ handle, title: handle === "sandals" ? "Sandals" : "Women's Shoes", products_count: 2 }));
const response = { ok: true, data: { collections }, status: 200 };

describe("scheduled per-store Shopify membership", () => {
  afterEach(() => { request.mockReset(); vi.useRealTimers(); });
  it("issues no requests after the store budget expires", async () => {
    await expect(collectShopifyCollectionMembership(config, { deadline: Date.now() - 1 })).rejects.toThrow("deadline");
    expect(request).not.toHaveBeenCalled();
  });
  it("rejects partial membership when a page exhausts its budget before the next collection", async () => {
    vi.useFakeTimers();
    const deadline = Date.now() + 50;
    request.mockResolvedValueOnce(response).mockImplementationOnce(async () => {
      vi.setSystemTime(deadline + 10);
      return { ok: true, status: 200, data: { products: [] } };
    });
    await expect(collectShopifyCollectionMembership(config, { deadline })).rejects.toThrow("deadline");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("does not fetch products when a capped list cannot qualify", async () => {
    request.mockResolvedValueOnce(response);
    await expect(collectShopifyCollectionMembership(config, { deadline: Date.now() + 60000, maxCollections: 1 }))
      .rejects.toThrow("collection cap");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("stops on a rate limit and does not visit the next category", async () => {
    request.mockResolvedValueOnce(response).mockResolvedValueOnce({ ok: false, status: 429, error: "HTTP 429" });
    await expect(collectShopifyCollectionMembership(config, { deadline: Date.now() + 60000 })).rejects.toThrow("HTTP 429");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
