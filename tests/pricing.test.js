import { describe, expect, test } from "vitest";
import { estimatePrice, fallbackQueries } from "../utils/pricing.js";

const listing = (title, value, extra = {}) => ({ title, price: { value: String(value), currency: "CAD" }, conditionId: "3000", ...extra });

describe("estimatePrice", () => {
    test("lower quartile of the asks, interpolated", () => {
        const query = "Ryzen 7 7800X3D";
        expect(estimatePrice([
            listing("AMD Ryzen 7 7800X3D", 400),
            listing("AMD Ryzen 7 7800X3D CPU", 500),
            listing("Ryzen 7 7800X3D processor", 600),
            listing("Ryzen 7 7800X3D tray", 800),
            listing("Ryzen 7 7800X3D new", 900),
        ], query)).toEqual({ priceCad: 500, listingCount: 5 });
        expect(estimatePrice([
            listing("AMD Ryzen 7 7800X3D", 400),
            listing("AMD Ryzen 7 7800X3D", 500),
        ], query)).toEqual({ priceCad: 425, listingCount: 2 });
        expect(estimatePrice([listing("AMD Ryzen 7 7800X3D", 433.333)], query)).toEqual({ priceCad: 433.33, listingCount: 1 });
    });

    test("drops listings far below the median", () => {
        expect(estimatePrice([
            listing("RTX 5070 box", 20),
            listing("RTX 5070", 1200),
            listing("RTX 5070", 1300),
            listing("RTX 5070", 1400),
        ], "RTX 5070")).toEqual({ priceCad: 1250, listingCount: 3 });
    });

    test("skips Ti, SUPER, XT, XTX and X3D variants the query didn't ask for", () => {
        const titles = (query, list) => list.filter(title => estimatePrice([listing(title, 100)], query).listingCount === 1);
        expect(titles("Gigabyte RTX 5070", [
            "Gigabyte GeForce RTX 5070 EAGLE OC SFF 12GB",
            "Gigabyte GeForce RTX 5070 Ti EAGLE OC SFF 16GB",
            "PRIME-RTX5070TI-O16G",
            "RTX 5070 Ti and RTX 5070 bundle",
        ])).toEqual(["Gigabyte GeForce RTX 5070 EAGLE OC SFF 12GB", "RTX 5070 Ti and RTX 5070 bundle"]);
        expect(titles("RTX 4070 SUPER", ["RTX 4070 SUPER 12GB", "RTX 4070 Ti SUPER"])).toEqual(["RTX 4070 SUPER 12GB"]);
        expect(titles("RTX 4070 Ti SUPER", ["RTX 4070 Ti SUPER 16GB", "RTX 4070 Ti 12GB"])).toEqual(["RTX 4070 Ti SUPER 16GB"]);
        expect(titles("RTX 3060 Ti", ["RTX 3060 Ti 8GB", "RTX 3060 12GB"])).toEqual(["RTX 3060 Ti 8GB"]);
        expect(titles("RX 7900 XT", ["Radeon RX 7900 XT 20GB", "Radeon RX 7900 XTX 24GB"])).toEqual(["Radeon RX 7900 XT 20GB"]);
        expect(titles("RX 9070", ["RX 9070 16GB", "RX 9070 XT 16GB"])).toEqual(["RX 9070 16GB"]);
        expect(titles("Ryzen 7 7700X", ["AMD Ryzen 7 7700X", "AMD Ryzen 7 7800X3D", "Ryzen 7 7700X3D"])).toEqual(["AMD Ryzen 7 7700X"]);
        expect(titles("Gigabyte AORUS XTREME RTX 4090", ["Gigabyte RTX 4090 XTREME WATERFORCE"])).toHaveLength(1);
        expect(titles("Corsair RM1000x 1000W", ["Corsair RM1000x 1000W Titanium"])).toHaveLength(1);
    });

    test("drops junk, other currencies, for-parts and other models", () => {
        expect(estimatePrice([
            listing("AMD Ryzen 7 7800X3D", 420),
            listing("AMD Ryzen 7 7800X3D BOX ONLY", 15),
            listing("Ryzen 7 7800X3D broken pins", 100),
            listing("Lot of 3 Ryzen 7800X3D", 1200),
            listing("AMD Ryzen 7 7800X3D", 300, { price: { value: "300", currency: "USD" } }),
            listing("AMD Ryzen 7 7800X3D", 90, { conditionId: "7000" }),
            listing("AMD Ryzen 7 7700X", 280),
        ], "Ryzen 7 7800X3D")).toEqual({ priceCad: 420, listingCount: 1 });
    });

    test("model numbers match regardless of spacing and punctuation", () => {
        expect(estimatePrice([listing("Intel I9 14900K desktop CPU", 700)], "Intel Core i9-14900K").listingCount).toBe(1);
    });

    test("no usable listings gives a price of 0", () => {
        expect(estimatePrice([], "RTX 3060")).toEqual({ priceCad: 0, listingCount: 0 });
        expect(estimatePrice(undefined, "RTX 3060")).toEqual({ priceCad: 0, listingCount: 0 });
    });
});

describe("fallbackQueries", () => {
    test("GPU tries brand + chipset model, then the model alone", () => {
        expect(fallbackQueries({ category: "GPU", brand: "Gigabyte", gpuDetails: { chipset: "Radeon RX 7900 GRE" } }))
            .toEqual(["Gigabyte RX 7900 GRE", "RX 7900 GRE"]);
    });

    test("RAM drops the trailing speed", () => {
        expect(fallbackQueries({ category: "RAM", searchQuery: "Kingston FURY Beast 32 GB DDR4 3733" }))
            .toEqual(["Kingston FURY Beast 32 GB DDR4"]);
    });

    test("other categories get no fallback", () => {
        expect(fallbackQueries({ category: "CPU", searchQuery: "AMD Ryzen 7 7800X3D" })).toEqual([]);
    });
});
