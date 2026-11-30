import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export default function Tooltip({
  content,
  children,
  placement = "top",
  delay = 340,
  className = "",
  style,
}) {
  const trigger = useRef(),
    tip = useRef(),
    timer = useRef(),
    [open, setOpen] = useState(false),
    [position, setPosition] = useState({ left: 0, top: 0, placement });
  const id = useId();
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (wait) => {
    cancel();
    timer.current = setTimeout(() => setOpen(true), wait);
  };
  const hide = () => {
    cancel();
    setOpen(false);
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current || !tip.current) return;
    const place = () => {
      const target = trigger.current.getBoundingClientRect(),
        box = tip.current.getBoundingClientRect(),
        gap = 9,
        padding = 8;
      let side = placement;
      if (side === "top" && target.top - box.height - gap < padding) side = "bottom";
      else if (side === "bottom" && target.bottom + box.height + gap > innerHeight - padding) side = "top";
      else if (side === "left" && target.left - box.width - gap < padding) side = "right";
      else if (side === "right" && target.right + box.width + gap > innerWidth - padding) side = "left";
      let left = target.left + target.width / 2 - box.width / 2,
        top = target.top - box.height - gap;
      if (side === "bottom") top = target.bottom + gap;
      if (side === "left") {
        left = target.left - box.width - gap;
        top = target.top + target.height / 2 - box.height / 2;
      }
      if (side === "right") {
        left = target.right + gap;
        top = target.top + target.height / 2 - box.height / 2;
      }
      left = Math.max(padding, Math.min(left, innerWidth - box.width - padding));
      top = Math.max(padding, Math.min(top, innerHeight - box.height - padding));
      setPosition({ left, top, placement: side });
    };
    place();
    const reposition = () => place();
    addEventListener("resize", reposition);
    addEventListener("scroll", reposition, true);
    const escape = (event) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("keydown", escape);
    return () => {
      removeEventListener("resize", reposition);
      removeEventListener("scroll", reposition, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open, placement, content]);
  useEffect(() => () => cancel(), []);
  if (!content) return children;
  const disabled = isValidElement(children) && children.props.disabled;
  const control =
    isValidElement(children) && open && !disabled
      ? cloneElement(children, {
          "aria-describedby": [children.props["aria-describedby"], id].filter(Boolean).join(" "),
        })
      : children;
  return (
    <>
      <span
        ref={trigger}
        className={`cn-tooltip-trigger ${className}`}
        style={style}
        tabIndex={disabled ? 0 : undefined}
        aria-describedby={open && disabled ? id : undefined}
        onMouseEnter={() => show(delay)}
        onMouseLeave={hide}
        onFocusCapture={() => show(60)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) hide();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
      >
        {control}
      </span>
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="cn-tooltip"
            data-placement={position.placement}
            style={{ left: position.left, top: position.top }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
