import { goTo } from "../../lib/goto";
import { t } from "../../lib/i18n";
import { wrappedYear } from "../../lib/fun";
import { dismissWrapped, useWrappedShown } from "../../lib/wrappednotice";

/** The corner card for Wrapped, once a year until closed or opened. */
export function WrappedNoticeCard() {
  const shown = useWrappedShown("notice");
  if (!shown) return null;
  const year = wrappedYear();
  return (
    <div className="dl dl-done fn-wrapped-notice">
      <div className="dl-head">
        <span className="dl-title">{t("Your {0} Wrapped is ready", { "0": year })}</span>
        <button className="dl-close" onClick={() => dismissWrapped("notice")} title={t("Dismiss")}>
          ×
        </button>
      </div>
      <p className="dl-label">{t("Your year in cards: best match, class, map, nemesis and more, each one shareable.")}</p>
      <button className="dl-go" onClick={() => goTo("wrapped")}>
        {t("Open Wrapped")}
      </button>
    </div>
  );
}
