// Turns raw eBay search results into one price estimate

// Listings that aren't a working copy of the part: empty boxes, broken units,
// accessories and multi-item lots
const JUNK_TITLE = /\b(box only|empty box|for parts|parts only|not working|broken|faulty|defective|untested|as[- ]is|bracket|backplate|shroud|replacement|water ?block|lot)\b/i;

// Lowercase with spaces and punctuation removed, so "i9-14900K", "i9 14900K"
// and "I914900K" all compare equal
function squash(text) {
    return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Suffixes that make a different, usually pricier, model when they follow a
// model number: "RTX 5070 Ti", "RX 7900 XTX", "Ryzen 7 7800X3D". Longest
// first, so "xtx" isn't read as "xt". Only checked after a word ending in a
// digit (or "x" for X3D), so "1000W Titanium" PSUs still match "1000W"
const VARIANT_SUFFIXES = ["super", "xtx", "xt", "ti"];

// The variant suffixes right after a model word, joined: "" for a plain
// "RTX 5070", "ti" for "5070 Ti", "tisuper" for "4070 Ti SUPER"
function variantAfter(word, after) {
    if (/\d$/.test(word)) {
        let variant = "";
        for (;;) {
            const rest = after.slice(variant.length);
            if (rest.startsWith("xtreme")) break; // Gigabyte AORUS XTREME
            const suffix = VARIANT_SUFFIXES.find(s => rest.startsWith(s));
            if (!suffix) break;
            variant += suffix;
        }
        return variant;
    }
    return word.endsWith("x") && after.startsWith("3d") ? "3d" : "";
}

// True if the title has the model word followed by the same variant as in the
// query: a "5070" query skips "RTX 5070 Ti" titles, and a "3060 Ti" query
// skips plain "RTX 3060" ones
function hasModelWord(squashedTitle, word, squashedQuery) {
    const queryAt = squashedQuery.indexOf(word);
    const wanted = variantAfter(word, squashedQuery.slice(queryAt + word.length));
    for (let i = squashedTitle.indexOf(word); i !== -1; i = squashedTitle.indexOf(word, i + 1)) {
        if (variantAfter(word, squashedTitle.slice(i + word.length)) === wanted) return true;
    }
    return false;
}

// eBay's search is fuzzy: "Gigabyte GAMING OC RX 9070 XT" also returns RX 9060 XT
// cards. A title must contain every query word that has a digit in it (model
// numbers, capacities, speeds) to count
function matchesModel(title, query) {
    const squashedTitle = squash(title);
    const squashedQuery = squash(query);
    return query
        .split(/\s+/)
        .filter(word => /\d/.test(word))
        .every(word => hasModelWord(squashedTitle, squash(word), squashedQuery));
}

// With fewer usable listings than this, the next, broader query is tried
export const MIN_LISTINGS = 5;

// Broader searches to try when a part's own query finds too few listings,
// most specific first. Only for categories where a near match prices the part
// fairly: a GPU by its chipset (board partner model names like "GAMING OC" are
// rarely searchable) and RAM without its exact speed (e.g. DDR4-3733 kits)
export function fallbackQueries(part) {
    if (part.category === "GPU" && part.gpuDetails) {
        // "GeForce RTX 3060 12GB" -> "RTX 3060", as in prisma/partSpecs.ts gpuModel()
        const model = part.gpuDetails.chipset
            .replace(/^(GeForce|Radeon|Intel Arc|Arc)\s+/i, "")
            .replace(/\s+\d+\s?GB$/i, "");
        return [`${part.brand} ${model}`, model];
    }
    if (part.category === "RAM" && part.searchQuery) {
        // "Kingston FURY Beast 32 GB DDR4 3733" -> "Kingston FURY Beast 32 GB DDR4"
        return [part.searchQuery.replace(/\s+\d+$/, "")];
    }
    return [];
}

// Value at fraction f (0-1) of a sorted list, interpolating between neighbours
function percentile(sortedValues, f) {
    const pos = (sortedValues.length - 1) * f;
    const low = Math.floor(pos);
    const high = Math.ceil(pos);
    return sortedValues[low] + (sortedValues[high] - sortedValues[low]) * (pos - low);
}

// Listings under this share of the median are dropped as accessories or empty
// boxes that the title filter missed (e.g. "$20 RTX 5070 box")
const MIN_SHARE_OF_MEDIAN = 0.4;

// Active listings are asking prices, and they run above what parts sell for:
// fairly priced listings sell quickly, overpriced ones stay up. The lower
// quartile of the asks tracks recent sold prices better than the median does
// (RTX 5070, Nov 2026: median ask $1,625, lower quartile $1,272, used sold
// prices about $1,100-1,300)
const ASK_PERCENTILE = 0.25;

// Returns { priceCad, listingCount }: the lower-quartile CAD asking price of
// the listings that look like the part itself, or a price of 0 if none do
export function estimatePrice(itemSummaries, query) {
    let prices = (itemSummaries ?? [])
        .filter(item => item?.price?.currency === "CAD")
        // eBay counts "For parts or not working" (7000) as a used condition, so
        // the search's USED filter lets it through
        .filter(item => item.conditionId !== "7000")
        .filter(item => !JUNK_TITLE.test(item.title ?? "") && matchesModel(item.title ?? "", query))
        .map(item => Number(item.price.value))
        .filter(price => price > 0)
        .sort((a, b) => a - b);

    if (prices.length === 0) {
        return { priceCad: 0, listingCount: 0 };
    }
    const floor = percentile(prices, 0.5) * MIN_SHARE_OF_MEDIAN;
    prices = prices.filter(price => price >= floor);
    const priceCad = Math.round(percentile(prices, ASK_PERCENTILE) * 100) / 100;
    return { priceCad, listingCount: prices.length };
}
