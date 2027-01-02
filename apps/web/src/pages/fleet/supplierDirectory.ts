export interface Supplier {
  id: string;
  name: string;
  version: number;
  hidden: boolean;
}

export interface SupplierPart {
  id: number;
  name: string;
  sku: string;
  barcode?: string;
  codes?: string[];
  detail_version?: number;
  description?: string;
  supplier_ref?: string | null;
}

export function supplierName(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

function searchText(value: string) {
  return supplierName(value).toLocaleLowerCase("ru").replace(/ё/g, "е");
}

export function matchesPart(part: SupplierPart, query: string) {
  const needle = searchText(query);
  return [part.name, part.sku, part.barcode, ...(part.codes ?? [])]
    .some(field => searchText(field ?? "").includes(needle));
}

export function supplierRows(
  suppliers: Supplier[], parts: SupplierPart[], hidden: boolean, query: string,
) {
  const needle = searchText(query);
  const links = new Map<string, SupplierPart[]>();
  for (const part of parts) {
    if (!part.supplier_ref) continue;
    const items = links.get(part.supplier_ref) ?? [];
    items.push(part);
    links.set(part.supplier_ref, items);
  }
  return suppliers.filter(s => s.hidden === hidden)
    .map(supplier => ({supplier, items: links.get(supplier.id) ?? []}))
    .filter(({supplier, items}) => !needle || searchText(supplier.name).includes(needle)
      || items.some(item => matchesPart(item, needle)));
}

export function supplierOptions(suppliers: Supplier[], current?: string | null) {
  return suppliers.filter(s => !s.hidden || s.id === current);
}

// Omit barcode, photo and placement. Sending a display barcode can replace a
// multi-code product's aliases, and a supplier change applies to all locations.
export function supplierEdit(part: SupplierPart, supplier: string | null) {
  if (part.detail_version == null) throw new Error("Обновите карточку товара");
  const {name, sku} = part;
  return {
    part: part.id, name, sku, previous: {name, sku},
    extra: {version: part.detail_version, description: part.description ?? "", supplier},
  };
}
