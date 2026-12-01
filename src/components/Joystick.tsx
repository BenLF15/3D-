import { useRef, useState } from 'react';

/** Shared joystick vector (x: strafe right, y: forward), each in [-1, 1]. */
export const joystickInput = { x: 0, y: 0 };

export function Joystick() {
  const ref = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);

  const update = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const R = r.width / 2;
    let dx = e.clientX - (r.left + R);
    let dy = e.clientY - (r.top + R);
    const l = Math.hypot(dx, dy);
    const max = R - 20;
    if (l > max) {
      dx = (dx / l) * max;
      dy = (dy / l) * max;
    }
    setKnob({ x: dx, y: dy });
    joystickInput.x = dx / max;
    joystickInput.y = -dy / max;
  };

  const end = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    joystickInput.x = 0;
    joystickInput.y = 0;
  };

  return (
    <div
      ref={ref}
      className="joystick"
      role="slider"
      aria-label="Bewegen"
      aria-valuetext="Joystick"
      onPointerDown={(e) => {
        e.stopPropagation();
        active.current = e.pointerId;
        ref.current!.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => active.current === e.pointerId && update(e)}
      onPointerUp={end}
      onPointerCancel={end}>
      <div className="knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
