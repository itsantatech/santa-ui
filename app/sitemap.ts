import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { fetchAdminList } from "@/lib/admin-api";
import { localizedSlugPath } from "@/lib/paths";

type ProductSlugRow = { slug: string; updatedAt?: string };
type SlugRow = ProductSlugRow & { isActive: boolean };
const locales = ["th", "en"] as const;
const sitemapPageSize = 1000;
const sitemapFetchBehavior = { next: { revalidate: 3600 } };

async function fetchAllActiveProducts(): Promise<{ items: ProductSlugRow[] }> {
  const firstPage = await fetchAdminList<ProductSlugRow>("/products/sitemap", {
    page: 1,
    pageSize: sitemapPageSize,
  }, sitemapFetchBehavior);

  if (!firstPage) {
    throw new Error("Unable to fetch the first product page for the sitemap.");
  }

  const remainingPages = await Promise.all(
    Array.from({ length: firstPage.meta.totalPages - 1 }, (_, index) =>
      fetchAdminList<ProductSlugRow>("/products/sitemap", {
        page: index + 2,
        pageSize: sitemapPageSize,
      }, sitemapFetchBehavior),
    ),
  );

  const completedPages = remainingPages.filter(
    (page): page is NonNullable<typeof page> => page !== null,
  );

  if (completedPages.length !== remainingPages.length) {
    throw new Error("Unable to fetch every product page for the sitemap.");
  }

  return { items: [firstPage, ...completedPages].flatMap((page) => page.items) };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const siteUrl = new URL(
    process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  );
  const [products, categories, brands, articles, news] = await Promise.all([
    fetchAllActiveProducts(),
    fetchAdminList<SlugRow>("/categories", { isActive: true, page: 1, pageSize: 1000 }, sitemapFetchBehavior),
    fetchAdminList<SlugRow>("/brands", { isActive: true, page: 1, pageSize: 1000 }, sitemapFetchBehavior),
    fetchAdminList<SlugRow>("/articles", { isActive: true, page: 1, pageSize: 1000 }, sitemapFetchBehavior),
    fetchAdminList<SlugRow>("/news-and-activities", { isActive: true, page: 1, pageSize: 1000 }, sitemapFetchBehavior),
  ]);
  if (!categories || !brands || !articles || !news) {
    throw new Error("Unable to fetch all content types for the sitemap.");
  }
  const staticPaths = ["", "/about-us", "/products", "/products/brands", "/articles", "/news-and-activities", "/faqs"];
  const rows = (items: ProductSlugRow[], prefix: string) => items.flatMap((item) => locales.map((locale) => ({ url: new URL(localizedSlugPath(locale, prefix, item.slug), siteUrl).toString(), lastModified: item.updatedAt ? new Date(item.updatedAt) : undefined })));
  const activeRows = (response: { items: SlugRow[] } | null, prefix: string) => rows((response?.items ?? []).filter((item) => item.isActive), prefix);
  return [
    ...locales.flatMap((locale) => staticPaths.map((path) => ({ url: new URL(`/${locale}${path}`, siteUrl).toString() }))),
    ...locales.flatMap((locale) => ["/privacy-policy", "/data-deletion"].map((path) => ({ url: new URL(`/${locale}${path}`, siteUrl).toString() }))),
    ...rows(products.items, "/products"), ...activeRows(categories, "/products/categories"), ...activeRows(brands, "/products/brands"), ...activeRows(articles, "/articles"), ...activeRows(news, "/news-and-activities"),
  ];
}
