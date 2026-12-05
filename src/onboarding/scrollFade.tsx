import {
  createElement,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";

export function useObScrollFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [wrapClass, setWrapClass] = useState("ob-scroll--no-overflow");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => {
      const overflows = el.scrollHeight > el.clientHeight + 1;
      if (!overflows) {
        setWrapClass("ob-scroll--no-overflow");
        return;
      }
      const atBottom =
        el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      setWrapClass(atBottom ? "ob-scroll--at-bottom" : "");
    };

    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);

  return { ref, wrapClass };
}

type ObScrollWrapProps = {
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>;

export function ObScrollWrap({
  className = "",
  children,
  ...rest
}: ObScrollWrapProps) {
  const { ref, wrapClass } = useObScrollFade<HTMLDivElement>();
  return (
    <div className={`ob-scroll-wrap ${wrapClass}`.trim()}>
      <div
        ref={ref}
        className={`ob-scroll-region ${className}`.trim()}
        {...rest}
      >
        {children}
      </div>
    </div>
  );
}

type ObScrollWrapAsProps = {
  as: "ul" | "div";
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLElement>;

export function ObScrollWrapAs({
  as,
  className = "",
  children,
  ...rest
}: ObScrollWrapAsProps) {
  const { ref, wrapClass } = useObScrollFade<HTMLElement>();
  return (
    <div className={`ob-scroll-wrap ${wrapClass}`.trim()}>
      {createElement(
        as,
        {
          ref,
          className: `ob-scroll-region ${className}`.trim(),
          ...rest,
        },
        children,
      )}
    </div>
  );
}