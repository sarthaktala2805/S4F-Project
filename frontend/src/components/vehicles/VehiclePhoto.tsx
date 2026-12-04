"use client";

import { useState } from "react";
import { ExternalLink, ImageOff } from "lucide-react";

export interface VehiclePhotoProps {
  make: string;
  model: string;
  imageUrl?: string | null;
  imageSourceUrl?: string | null;
  imageAttribution?: string | null;
  imageLicense?: string | null;
  compact?: boolean;
  className?: string;
}

export default function VehiclePhoto({
  make,
  model,
  imageUrl,
  imageSourceUrl,
  imageAttribution,
  imageLicense,
  compact = false,
  className = "",
}: VehiclePhotoProps) {
  const [failed, setFailed] = useState(false);
  const hasPhoto = Boolean(imageUrl && imageUrl.trim().length > 0 && !failed);
  const safeSource =
    imageSourceUrl &&
    (imageSourceUrl.startsWith("https://") || imageSourceUrl.startsWith("http://"))
      ? imageSourceUrl
      : null;

  if (!hasPhoto) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-800/90 bg-slate-950/80 text-center text-slate-400 ${
          compact ? "h-28 px-3 py-2" : "h-44 px-4 py-4"
        } ${className}`}
      >
        <ImageOff className="h-5 w-5 text-slate-500" aria-hidden="true" />
        <p className="text-[11px] font-semibold text-slate-300">
          No Verified Photo Available
        </p>
        {!compact && (
          <p className="text-[10px] text-slate-500">
            Exact image for {make} {model} unavailable (never substituted)
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950 ${
        compact ? "h-28" : "h-44"
      } ${className}`}
    >
      <img
        src={imageUrl!}
        alt={`${make} ${model}`}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
      />
      {(imageLicense || imageAttribution) && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent px-2.5 py-1.5 text-[10px] text-slate-200">
          <span className="truncate">
            {[imageLicense, imageAttribution].filter(Boolean).join(" • ")}
          </span>
          {safeSource && (
            <a
              href={safeSource}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Photo source for ${make} ${model}`}
              className="inline-flex shrink-0 items-center gap-0.5 text-cyan-300 hover:text-cyan-200"
            >
              <span>Source</span>
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
