import { useRef } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import imageCompression from "browser-image-compression";

async function jpeg(file: File) {
  const packed = await imageCompression(file, {
    fileType: "image/jpeg",
    maxWidthOrHeight: 1024,
    maxSizeMB: 0.54,
    initialQuality: 0.88,
    useWebWorker: false,
  });
  const image = await imageCompression.getDataUrlFromFile(packed);
  if (!image.startsWith("data:image/jpeg;base64,") || packed.size > 600000) throw Error();
  return image.split(",")[1];
}

export type PhotoValue = {jpeg?: string; busy?: boolean; error?: string};

export function StockPartPhoto({value, change, disabled}: {
  value: PhotoValue; change: (next: PhotoValue) => void; disabled: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  async function pick(file: File) {
    const current = ++request.current;
    change({busy: true});
    try {
      const result = await jpeg(file);
      if (request.current === current && picker.current) change({jpeg: result});
    } catch {
      if (request.current === current && picker.current) {
        change({error: "Не удалось загрузить фото. Выберите JPEG, PNG или WebP."});
      }
    }
  }
  return <section>
    <div className="hb-add-image">
      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp"
        aria-label="Фото товара" tabIndex={-1} ref={picker} disabled={disabled}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void pick(file);
        }}/>
      <button type="button" className="hb-key" disabled={disabled || value.busy} onClick={() => picker.current?.click()}>
        <span className="hb-thumb">
          {value.jpeg ? <img src={"data:image/jpeg;base64," + value.jpeg} alt="Фото товара"/> : <ImagePlus size={27}/>}
        </span>
        <span><b>{value.busy ? "Обработка…" : value.jpeg ? "Заменить фото" : "Добавить фото"}</b>
          <small>JPEG, PNG или WebP</small>
        </span>
      </button>
      {(value.jpeg || value.error) && <button className="hb-icon" disabled={disabled} type="button"
        onClick={() => change({})} aria-label="Убрать фото"><Trash2 size={18}/></button>}
    </div>
    {value.error && <p role="alert" className="text-red-600 mt-2">{value.error}</p>}
  </section>;
}
