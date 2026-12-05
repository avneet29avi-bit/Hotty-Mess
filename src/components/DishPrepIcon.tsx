interface DishPrepIconProps {
  categoryName: string;
  itemName: string;
  className?: string;
}

export function DishPrepIcon({
  categoryName,
  itemName,
  className = 'h-12 w-12',
}: DishPrepIconProps) {
  const lowerCat = categoryName.toLowerCase();
  const lowerItem = itemName.toLowerCase();

  // Crispy Chicken (Chicken Popcorn, Chicken Strips, Cheesy Chicken Popcorn)
  if (lowerCat.includes('chicken') || lowerItem.includes('popcorn') || lowerItem.includes('strips')) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M15 28H49L44 54C43.6 56.2 41.7 57.8 39.5 57.8H24.5C22.3 57.8 20.4 56.2 20 54L15 28Z"
          fill="#DC2626"
          fillOpacity="0.22"
          stroke="#F87171"
          strokeWidth="2.75"
          strokeLinejoin="round"
        />
        <path d="M23 28L25 57M32 28V57M41 28L39 57" stroke="#F87171" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.55" />
        <circle cx="23" cy="21" r="6.5" fill="#F59E0B" fillOpacity="0.32" stroke="#FBBF24" strokeWidth="2.5" />
        <circle cx="33" cy="17" r="7.5" fill="#F59E0B" fillOpacity="0.4" stroke="#FBBF24" strokeWidth="2.5" />
        <circle cx="42.5" cy="21.5" r="6" fill="#F59E0B" fillOpacity="0.32" stroke="#FBBF24" strokeWidth="2.5" />
      </svg>
    );
  }

  // Rolls (Chicken Tikka Roll, Paneer Tikka Roll, etc.)
  if (lowerCat.includes('roll') || lowerItem.includes('roll')) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <g transform="rotate(-24 32 32)">
          <rect
            x="10"
            y="20"
            width="44"
            height="24"
            rx="12"
            fill="#F59E0B"
            fillOpacity="0.22"
            stroke="#FBBF24"
            strokeWidth="2.75"
          />
          <path
            d="M22 20V44M32 20V44M42 20V44"
            stroke="#FDE68A"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeOpacity="0.6"
          />
          <circle cx="16" cy="32" r="4.5" fill="#EF4444" fillOpacity="0.8" />
          <circle cx="48" cy="32" r="4.5" fill="#10B981" fillOpacity="0.8" />
        </g>
      </svg>
    );
  }

  // Fries (Salted Fries, Peri Peri Fries, Loaded Peri Peri Fries)
  if (lowerCat.includes('fries') || lowerItem.includes('fries')) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path d="M20 27L17 11M27 26L25 8M33 26L34 7M40 26L43 10M45 27L49 14" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round" />
        <path
          d="M15 26H49L44 54C43.6 56.2 41.7 57.8 39.5 57.8H24.5C22.3 57.8 20.4 56.2 20 54L15 26Z"
          fill="#DC2626"
          fillOpacity="0.25"
          stroke="#F87171"
          strokeWidth="2.75"
          strokeLinejoin="round"
        />
        <path d="M25 41H39" stroke="#FCA5A5" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }

  // Pav (Chicken Keema Pav)
  if (lowerCat.includes('pav') || lowerItem.includes('pav')) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M10 34C10 25 18 20 30 20H34C46 20 54 25 54 34V40C54 44 50 47 46 47H18C14 47 10 44 10 40V34Z"
          fill="#F59E0B"
          fillOpacity="0.22"
          stroke="#FBBF24"
          strokeWidth="2.75"
        />
        <path d="M11 35H53" stroke="#F59E0B" strokeWidth="2.2" strokeOpacity="0.6" />
        <circle cx="24" cy="28" r="2.2" fill="#FDE68A" />
        <circle cx="33" cy="26" r="2.2" fill="#FDE68A" />
        <circle cx="41" cy="29" r="2.2" fill="#FDE68A" />
      </svg>
    );
  }

  // Pasta (Veg Firecracker Pasta)
  if (lowerCat.includes('pasta') || lowerItem.includes('pasta')) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M12 31H52C52 43 44 52 32 52C20 52 12 43 12 31Z"
          fill="#DC2626"
          fillOpacity="0.22"
          stroke="#F87171"
          strokeWidth="2.75"
          strokeLinejoin="round"
        />
        <path
          d="M18 30C20 22 26 20 32 23C38 26 44 20 46 30"
          stroke="#FBBF24"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M23 22C26 17 31 16 35 19C39 22 42 18 44 22"
          stroke="#F59E0B"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Tikka / Grill Skewers (default fallback too)
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 52L52 12" stroke="#D4D4D8" strokeWidth="2.75" strokeLinecap="round" />
      <rect
        x="17"
        y="34"
        width="11"
        height="11"
        rx="3"
        transform="rotate(-45 17 34)"
        fill="#EF4444"
        fillOpacity="0.35"
        stroke="#F87171"
        strokeWidth="2.5"
      />
      <rect
        x="27"
        y="24"
        width="11"
        height="11"
        rx="3"
        transform="rotate(-45 27 24)"
        fill="#F59E0B"
        fillOpacity="0.35"
        stroke="#FBBF24"
        strokeWidth="2.5"
      />
      <rect
        x="37"
        y="14"
        width="11"
        height="11"
        rx="3"
        transform="rotate(-45 37 14)"
        fill="#EF4444"
        fillOpacity="0.35"
        stroke="#F87171"
        strokeWidth="2.5"
      />
    </svg>
  );
}
