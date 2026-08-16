import { useState, useEffect, useRef, type ReactElement } from "react";
import { Group, Image as KImage, Path, Rect } from "react-konva";
import type { LabelObject } from "@zplab/core/types/Group";
import { dotsToPx } from "@zplab/core/lib/coordinates";
import { loadImage } from "@zplab/core/lib/loadImage";
import { monoPreviewCanvas } from "@zplab/core/lib/imageToZpl";
import { useColorScheme } from "../../hooks/useColorScheme";
import { selectionHandlers, type KonvaObjectProps } from "./konvaObjectProps";
import { setMeasuredBounds, clearMeasuredBounds } from "./measuredBoundsCache";

type ImageDbLabelObject = Extract<LabelObject, { type: "imagedb" }>;
type Props = Omit<KonvaObjectProps, "obj"> & { obj: ImageDbLabelObject };

/** «Imagen DB» renderer. Unlike the static `image` type there is no locally
 *  cached bitmap: the dispatcher in KonvaObject passes `obj` already run
 *  through `applyBindingToObject`, so `obj.props.content` is either the
 *  resolved preview value (a `data:image/...` URL from the Odoo catalog's
 *  sample product, see label_template.py::_resolver_campo_imagen_muestra)
 *  or the raw `«odoo.image.key»` marker/empty string when there is no
 *  sample product configured — same situation text/barcode fields are in
 *  today without a sample product, so this mirrors their dashed placeholder
 *  rather than inventing new UX. */
export function ImageDbObject({
  obj,
  scale,
  dpmm,
  offsetX,
  offsetY,
  isSelected,
  onSelect,
  dragHandlers,
}: Props) {
  const p = obj.props;
  const colors = useColorScheme();
  const dataUrl = p.content.startsWith("data:") ? p.content : null;

  const [htmlImg, setHtmlImg] = useState<HTMLImageElement | null>(null);
  const prevDataUrlRef = useRef<string | null>(dataUrl);
  if (prevDataUrlRef.current !== dataUrl) {
    prevDataUrlRef.current = dataUrl;
    setHtmlImg(null);
  }
  useEffect(() => {
    if (!dataUrl) return;
    let active = true;
    void loadImage(dataUrl)
      .then((img) => {
        if (active) setHtmlImg(img);
      })
      .catch(() => {
        // A sample that fails to decode just falls back to the placeholder.
      });
    return () => {
      active = false;
    };
  }, [dataUrl]);

  const w = dotsToPx(p.widthDots, scale, dpmm);
  const h = dotsToPx(p.heightDots, scale, dpmm);
  const preview = htmlImg ? monoPreviewCanvas(htmlImg, p.widthDots, p.threshold) : null;
  const x = offsetX + dotsToPx(obj.x, scale, dpmm);
  const y = offsetY + dotsToPx(obj.y, scale, dpmm);

  useEffect(() => {
    if (p.widthDots <= 0 || p.heightDots <= 0) {
      clearMeasuredBounds(obj.id);
      return;
    }
    setMeasuredBounds(obj.id, { width: p.widthDots, height: p.heightDots });
  }, [obj.id, p.widthDots, p.heightDots]);
  useEffect(() => () => clearMeasuredBounds(obj.id), [obj.id]);

  const handleDragMove = dragHandlers?.onDragMove;
  const handleDragEnd = dragHandlers?.onDragEnd;

  if (preview) {
    return (
      <Group
        id={obj.id}
        x={x}
        y={y}
        draggable={!obj.locked}
        {...selectionHandlers(onSelect)}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
      >
        <KImage
          image={preview}
          width={w}
          height={h}
          imageSmoothingEnabled={false}
          stroke={isSelected ? colors.selection : undefined}
          strokeWidth={isSelected ? 2 : 0}
          strokeScaleEnabled={false}
        />
      </Group>
    );
  }

  return (
    <Group
      id={obj.id}
      x={x}
      y={y}
      draggable={!obj.locked}
      {...selectionHandlers(onSelect)}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
    >
      <Rect
        width={w}
        height={h}
        fill="#f9fafb"
        stroke={isSelected ? colors.selection : "#9ca3af"}
        strokeWidth={isSelected ? 2 : 1}
        dash={[4, 2]}
      />
      <PlaceholderIcon w={w} h={h} />
    </Group>
  );
}

/** Heroicons "photo" outline; same icon as the static image placeholder so
 *  an unresolved DB image reads consistently with an unresolved upload. */
const PHOTO_ICON_PATH =
  "M2.25 15.75l5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z";
const PHOTO_ICON_VIEWBOX = 24;

function PlaceholderIcon({ w, h }: { w: number; h: number }): ReactElement {
  const target = Math.max(Math.min(w, h) * 0.6, 12);
  const scale = target / PHOTO_ICON_VIEWBOX;
  return (
    <Path
      data={PHOTO_ICON_PATH}
      x={(w - target) / 2}
      y={(h - target) / 2}
      scaleX={scale}
      scaleY={scale}
      stroke="#6b7280"
      strokeWidth={1.5 / scale}
      fillEnabled={false}
      lineCap="round"
      lineJoin="round"
    />
  );
}
