import {assetUrl} from "../../config/staticDemo";
import { useEffect, useState } from "react";
import { posters } from "../../services/persistence/posters";
export function PosterImage({
  id,
  alt,
  full = false,
}: {
  id: string;
  alt: string;
  full?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (id === "bundled:srujana") {
      setUrl(assetUrl("srujana-historical-sample.jpeg"));
      setError("");
      return;
    }
    let active = true;
    let source = "";
    setUrl("");
    setError("");
    posters
      .get(id)
      .then((asset) => {
        if (!active) return;
        if (!asset) {
          setError(
            "Poster unavailable on this device. The structured event details are below.",
          );
          return;
        }
        source = URL.createObjectURL(asset.blob);
        setUrl(source);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
      if (source) URL.revokeObjectURL(source);
    };
  }, [id]);
  if (error)
    return (
      <p className="poster-message" role="status">
        {error}
      </p>
    );
  if (!url)
    return (
      <p className="poster-message" role="status">
        Loading poster…
      </p>
    );
  return (
    <img
      className={full ? "poster-image full-poster" : "poster-image"}
      src={url}
      alt={alt}
    />
  );
}
