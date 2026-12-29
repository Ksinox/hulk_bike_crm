import { useEffect, useRef, useState } from "react";
import { ScanLine } from "lucide-react";

export function StockScanner({ onCode }: { onCode: (code: string) => void }) {
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(onCode);
  callback.current = onCode;
  useEffect(() => {
    if (!active) return;
    let cancelled = false,
      stream: MediaStream | undefined,
      timer: number;
    function stop() {
      stream?.getTracks().forEach((track) => track.stop());
    }
    function onVisibility() { if (stream && document.hidden) close(); }
    function close() {
      setActive(false);
    }
    async function start() {
      try {
        if (!navigator.mediaDevices) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        if (cancelled || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        const { BrowserMultiFormatReader } = await import("@zxing/library");
        const reader = new BrowserMultiFormatReader();
        while (!cancelled) {
          let code: string | undefined;
          try {
            code = reader.decode(video.current!).getText();
          } catch {
            // В кадре пока нет читаемого кода.
          }
          if (cancelled) return;
          if (code) {
            callback.current(code);
            close();
            return;
          }
          await new Promise<void>((resolve) => {
            timer = window.setTimeout(resolve, 200);
          });
        }
      } catch {
        if (!cancelled) {
          setMessage("Сканер недоступен. Введите код вручную.");
          close();
        }
      }
    }
    void start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);
  return (
    <>
      <button
        type="button"
        className="flex min-h-11 items-center gap-2 font-semibold text-blue"
        onClick={() => {
          setMessage("");
          setActive(!active);
        }}
      >
        <ScanLine size={20} />
        {active ? "Закрыть камеру" : "Сканировать код"}
      </button>
      {message && <p role="status">{message}</p>}
      {active && (
        <video
          ref={video}
          className="max-h-52 w-full bg-black"
          muted
          playsInline
        />
      )}
    </>
  );
}
