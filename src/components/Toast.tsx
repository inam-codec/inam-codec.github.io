interface ToastProps {
  message: string | null;
}

export function Toast({ message }: ToastProps) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="no-print fixed left-4 right-4 bottom-36 max-w-[440px] mx-auto bg-[var(--ink)] text-[var(--bg)] px-4 py-2.5 rounded-full text-center text-sm font-semibold shadow-xl z-50 anim-rise"
    >
      {message}
    </div>
  );
}
