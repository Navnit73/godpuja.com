/* eslint-disable @next/next/no-img-element -- CMS images can come from any HTTPS host; Cloudinary URLs get responsive transforms via lib/image */
import { responsive, sized } from "@/lib/image";

type Props = {
  src: string;
  alt: string;
  width: number;
  height: number;
  sizes?: string;
  maxWidth?: number;
  priority?: boolean;
  className?: string;
};

/**
 * Unified storefront image element: enforces explicit width/height (preventing CLS), adds Cloudinary responsive
 * srcSet/sizes (or fixed width resize for thumbnails), async decoding, and lazy/high-priority loading defaults.
 */
export default function StoreImage({
  src,
  alt,
  width,
  height,
  sizes,
  maxWidth,
  priority = false,
  className,
}: Props) {
  const attrs = sizes ? responsive(src, sizes, maxWidth ?? width) : { src: sized(src, maxWidth ?? width * 2) };
  return (
    <img
      {...attrs}
      alt={alt}
      width={width}
      height={height}
      loading={priority ? undefined : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
    />
  );
}
