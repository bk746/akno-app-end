import { useMemo } from "react";
import { Share } from "lucide-react";
import { PushPage } from "../PushPage/PushPage";
import { DevisPaper } from "./DevisPaper";
import { devisDetailToDDoc } from "../../lib/devisDoc";
import { loadMakePdf } from "../../lib/loadDevisPdf";
import { getDevisDetail } from "../../store/devis";

const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";

export type DevisApercuProps = {
  devisId: string;
  open: boolean;
  onClose: () => void;
};

export function DevisApercu({ devisId, open, onClose }: DevisApercuProps) {
  const detail = getDevisDetail(devisId);
  const doc = useMemo(
    () => (detail ? devisDetailToDDoc(detail) : null),
    [devisId, detail],
  );
  const fileName = detail?.number
    ? `${detail.number.replace(/\s+/g, "")}.pdf`
    : "devis.pdf";

  const sharePdf = async () => {
    if (!doc) return;
    const makePdf = await loadMakePdf();
    const pdf = makePdf(doc);
    const blob = pdf.output("blob");
    const file = new File([blob], fileName, { type: "application/pdf" });

    try {
      if (
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({ files: [file], title: fileName });
        return;
      }
    } catch {
      /* fallback download */
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PushPage open={open} onClose={onClose} title="" transparentHeader>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          height: "100%",
          background: "#e8e8ed",
          position: "relative",
        }}
      >
        <header
          style={{
            position: "absolute",
            insetInline: 0,
            top: 0,
            zIndex: 10,
            paddingTop: NAV_TOP,
            paddingInline: 8,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              height: 44,
              pointerEvents: "auto",
            }}
          >
            <button
              type="button"
              onClick={() => void sharePdf()}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                margin: 0,
                padding: "8px 14px",
                border: "none",
                borderRadius: 999,
                background: "#007aff",
                color: "#fff",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
                WebkitTapHighlightColor: "transparent",
              }}
            >
              <Share size={17} strokeWidth={2.2} aria-hidden />
              Partager
            </button>
          </div>
        </header>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain",
            touchAction: "pan-y",
            padding: `calc(${NAV_TOP} + 52px) 16px calc(env(safe-area-inset-bottom, 0px) + 16px)`,
            boxSizing: "border-box",
          }}
        >
          {doc ? <DevisPaper d={doc} /> : (
            <p style={{ textAlign: "center", color: "#8e8e93", padding: 24 }}>
              Devis introuvable
            </p>
          )}
        </div>
      </div>
    </PushPage>
  );
}

export default DevisApercu;