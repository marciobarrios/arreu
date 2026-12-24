const paths = {
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3.5 9.5h17M3.5 14.5h17M12 3c-5 5.5-5 12.500 0 18M12 3c5 5.500 5 12.500 0 18",
  list: "M4 6h10M4 12h10M4 18h10M18 5.500l1.200 1.200L21.500 4M18 11.500l1.200 1.200 2.300-2.700M18 17.500l1.200 1.200 2.300-2.700",
  route: "M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  passport: "M6 3h12v18H6zM12 13.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9.500 17h5",
  gear: "M10.4 5.5L10.6 2.9L13.4 2.9L13.6 5.5A6.7 6.7 0 0 1 15.5 6.3L17.4 4.6L19.4 6.6L17.7 8.5A6.7 6.7 0 0 1 18.5 10.4L21.1 10.6L21.1 13.4L18.5 13.6A6.7 6.7 0 0 1 17.7 15.5L19.4 17.4L17.4 19.4L15.5 17.7A6.7 6.7 0 0 1 13.6 18.5L13.4 21.1L10.6 21.1L10.4 18.5A6.7 6.7 0 0 1 8.5 17.7L6.6 19.4L4.6 17.4L6.3 15.5A6.7 6.7 0 0 1 5.5 13.6L2.9 13.4L2.9 10.6L5.5 10.4A6.7 6.7 0 0 1 6.3 8.5L4.6 6.6L6.6 4.6L8.5 6.3A6.7 6.7 0 0 1 10.4 5.5ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z",
  close: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4.500 4.500",
  check: "M5 12.500l4.500 4.500L19 7.500",
  up: "M6 14.500l6-6 6 6",
  down: "M6 9.500l6 6 6-6",
  left: "M14.500 6l-6 6 6 6",
  right: "M9.500 6l6 6-6 6",
  dice: "M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01",
  lamp: "M8 10h8l2 5H6zM12 10V4M9 4h6M8 18l-1 2.500M12 18v2.500M16 18l1 2.500",
  star: "M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700L12 16.800l-5.100 2.700 1-5.700-4.100-4 5.700-.8z",
  image: "M4 5h16v14H4zM4 16l4.500-4.500 4 4L15 13l5 4.500M15.500 9.500h.01",
  video: "M4 6h11v12H4zM15 10.500l5.500-3v9l-5.500-3",
  trash: "M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7",
};
export type IconName = keyof typeof paths;
export const Icon = ({ name, size = 20, fill }: { name: IconName; size?: number; fill?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={name === "dice" ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
);
