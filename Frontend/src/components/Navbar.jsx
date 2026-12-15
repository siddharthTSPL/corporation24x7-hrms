import React, {
  useEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { FaBars, FaSearch, FaTimes } from "react-icons/fa";
import { useAuth } from "../auth/store/getmeauth/getmeauth";
import NotificationBell from "./notifications/NotificationBell";
import XpChip from "./gamification/XpChip";
import ConvsLauncher from "./convs/ConvsLauncher";

/* ---------------- search helpers ---------------- */

const LOGOUT_RE = /^(log\s?-?out|sign\s?-?out)$/i;

const LOGOUT_ITEM = {
  id: "logout",
  label: "Logout",
  description: "Sign out from your account",
  action: "logout",
};

// Nested object/array se sirf string/number values nikalta hai
const flattenValues = (value, depth = 0) => {
  if (value == null || depth > 3) return [];
  if (typeof value === "string" || typeof value === "number")
    return [String(value)];
  if (Array.isArray(value))
    return value.flatMap((v) => flattenValues(v, depth + 1));
  if (typeof value === "object")
    return Object.values(value).flatMap((v) => flattenValues(v, depth + 1));
  return [];
};

const getLabel = (item) =>
  item?.label ||
  item?.title ||
  item?.name ||
  [item?.f_name, item?.l_name].filter(Boolean).join(" ") ||
  item?.email ||
  "Untitled";

const getSubLabel = (item) =>
  item?.description || item?.role || item?.category || item?.email || "";

// Fallback: agar parent se data nahi aaya to sidebar/nav ke links collect karo
// (sidebar ka apna Logout link list me dobara na aaye, isliye use skip karte hain)
const collectNavLinks = () => {
  const seen = new Set();
  const list = [];
  document.querySelectorAll("aside a, nav a").forEach((el) => {
    const label = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!label || LOGOUT_RE.test(label) || seen.has(label.toLowerCase()))
      return;
    seen.add(label.toLowerCase());
    list.push({ label, description: "Page", __el: el });
  });
  return list;
};

function Navbar({ collapsed, setCollapsed, data = [], onSelect, onLogout }) {
  const { data: auth } = useAuth();

  const employee = auth?.data?.employee;
  const manager = auth?.data?.manager;
  const superAdmin = auth?.data?.superAdmin;
  const admin = auth?.data?.user || auth?.data?.admin || auth?.data;
  const person =
    auth?.role === "superadmin"
      ? superAdmin
      : auth?.role === "manager"
        ? manager
        : auth?.role === "employee"
          ? employee
          : admin;

  const [dateTime, setDateTime] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [navLinks, setNavLinks] = useState([]);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");

  const hasExternalData = Array.isArray(data) && data.length > 0;

  /* ---------- date / time ---------- */
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setDateTime(
        now.toLocaleString("en-IN", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 60000);
    return () => clearInterval(interval);
  }, []);

  /* ---------- debounce ---------- */
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 200);
    return () => clearTimeout(t);
  }, [search]);

  /* ---------- Ctrl/Cmd + K : search bar par seedha jao ---------- */
  useEffect(() => {
    const onShortcut = (e) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault(); // browser ka default (address/search bar) rok do
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.select(); // purana text select ho jaye, seedha naya type karo
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);

  /* ---------- bahar click par dropdown band ---------- */
  useEffect(() => {
    const onClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  /* ---------- searchable source ---------- */
  const source = useMemo(
    () => [...(hasExternalData ? data : navLinks), LOGOUT_ITEM],
    [hasExternalData, data, navLinks],
  );

  const indexedData = useMemo(
    () =>
      source.map((item) => ({
        item,
        text: (item.__el || item.action
          ? `${item.label} ${item.description || ""}`
          : flattenValues(item).join(" ")
        ).toLowerCase(),
      })),
    [source],
  );

  const results = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    return indexedData
      .filter(({ text }) => words.every((w) => text.includes(w)))
      .map(({ item }) => item);
  }, [debounced, indexedData]);

  useEffect(() => setActiveIndex(-1), [debounced]);

  const refreshNavLinks = useCallback(() => {
    if (!hasExternalData) setNavLinks(collectNavLinks());
  }, [hasExternalData]);

  /* ---------- logout ---------- */
  // Page par "Logout" / "Sign out" likha hua clickable dhundho (is search box ke
  // apne dropdown ko chhod kar) aur use click karo.
  const clickPageLogout = useCallback(() => {
    const matches = Array.from(
      document.querySelectorAll("button, a, [role='button'], li, div, span, p"),
    ).filter(
      (el) =>
        !(searchRef.current && searchRef.current.contains(el)) &&
        LOGOUT_RE.test((el.textContent || "").replace(/\s+/g, " ").trim()),
    );
    const pick =
      matches.find((el) =>
        el.closest("aside, nav, [class*='sidebar' i], [id*='sidebar' i]"),
      ) || matches[0];
    if (!pick) return false;
    const target =
      pick.closest("button, a, [role='button']") ||
      pick.querySelector("button, a, [role='button']") ||
      pick;
    target.click();
    return true;
  }, []);

  const runLogout = useCallback(
    (item) => {
      if (typeof onLogout === "function") return onLogout();
      if (typeof onSelect === "function") return onSelect(item);
      if (!clickPageLogout()) {
        console.warn(
          "[Navbar] Logout: onLogout prop nahi diya aur page par Logout button nahi mila.",
        );
      }
    },
    [onLogout, onSelect, clickPageLogout],
  );

  const handlePick = useCallback(
    (item) => {
      setOpen(false);
      setSearch("");
      setDebounced("");

      if (item.action === "logout") {
        // dropdown band hone ke baad chalao, taaki click ke time wo DOM me na ho
        setTimeout(() => runLogout(item), 0);
        return;
      }

      if (item.__el) {
        item.__el.click();
      } else if (typeof onSelect === "function") {
        onSelect(item);
      }
    },
    [onSelect, runLogout],
  );

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      setOpen(false);
      e.currentTarget.blur();
      return;
    }
    if (!open || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      handlePick(results[activeIndex >= 0 ? activeIndex : 0]);
    }
  };

  const handleToggle = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, [setCollapsed]);

  /* ---------- user display ---------- */
  const displayName = useMemo(() => {
    if (auth?.role === "admin")
      return (
        `${admin?.f_name || ""} ${admin?.l_name || ""}`.trim() ||
        admin?.organisation_name ||
        admin?.email ||
        "Admin"
      );

    if (auth?.role === "manager")
      return (
        `${manager?.f_name || ""} ${manager?.l_name || ""}`.trim() || "Manager"
      );

    if (auth?.role === "employee")
      return (
        `${employee?.f_name || ""} ${employee?.l_name || ""}`.trim() ||
        "Employee"
      );

    if (auth?.role === "superadmin")
      return (
        `${superAdmin?.f_name || ""} ${superAdmin?.l_name || ""}`.trim() ||
        superAdmin?.organisation_name ||
        superAdmin?.email ||
        "Super Admin"
      );

    return "";
  }, [auth, employee, manager, admin, superAdmin]);

  const initial = displayName?.trim().charAt(0).toUpperCase() || "U";
  const profileImage = person?.profile_image || null;

  useEffect(() => setAvatarFailed(false), [profileImage]);

  const showDropdown = open && search.trim().length > 0;

  return (
    <div className="w-full bg-white border-b px-4 md:px-6 py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
      <div className="flex items-center gap-3">
        <button
          onClick={handleToggle}
          className="hidden md:flex p-2 rounded-lg hover:bg-gray-200 shrink-0"
        >
          <FaBars className="text-black" />
        </button>

        {/* Fixed width + shrink-0: type/focus karne par jagah nahi badlegi */}
        <div
          ref={searchRef}
          className="relative w-full sm:w-60 md:w-72 md:shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            placeholder="Search..."
            aria-keyshortcuts="Control+K Meta+K"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              refreshNavLinks();
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            className="w-full pl-9 pr-8 py-2 rounded-lg border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#730042]"
          />
          <FaSearch className="absolute left-3 top-3 text-gray-400 text-sm pointer-events-none" />

          {!search && (
            <kbd className="hidden md:inline-flex absolute right-2 top-2 items-center gap-0.5 px-1.5 py-0.5 rounded border bg-gray-50 text-[10px] font-medium text-gray-400 pointer-events-none select-none">
              {isMac ? "⌘" : "Ctrl"} K
            </kbd>
          )}

          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch("");
                setDebounced("");
              }}
              className="absolute right-2 top-2.5 text-gray-400 hover:text-gray-600"
            >
              <FaTimes className="text-sm" />
            </button>
          )}

          {/* Absolute dropdown: header ka layout bilkul nahi hilta */}
          {showDropdown && (
            <div className="absolute left-0 top-full mt-1 w-full min-w-[260px] bg-white border rounded-lg shadow-lg z-50 overflow-hidden">
              <div className="px-3 py-2 text-xs text-[#00A8E8] border-b bg-gray-50">
                {results.length} result(s) found
              </div>

              {results.length > 0 ? (
                <ul className="max-h-72 overflow-y-auto">
                  {results.slice(0, 50).map((item, i) => (
                    <li key={item?.id ?? item?._id ?? `${getLabel(item)}-${i}`}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handlePick(item)}
                        onMouseEnter={() => setActiveIndex(i)}
                        className={`w-full text-left px-3 py-2 text-sm ${
                          i === activeIndex ? "bg-gray-100" : "hover:bg-gray-50"
                        }`}
                      >
                        <div className="font-medium text-gray-800 truncate">
                          {getLabel(item)}
                        </div>
                        {getSubLabel(item) && (
                          <div className="text-xs text-gray-500 truncate">
                            {getSubLabel(item)}
                          </div>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-3 py-3 text-sm text-gray-500">
                  Result Not Found
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between md:justify-end gap-4">
        <div className="text-xs sm:text-sm text-gray-600 whitespace-nowrap shrink-0">
          {dateTime}
        </div>

        <XpChip />

        <ConvsLauncher />

        <NotificationBell />

        {profileImage && !avatarFailed ? (
          <img
            src={profileImage}
            alt="avatar"
            className="w-10 h-10 rounded-full object-cover shrink-0"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-gray-500 text-white flex items-center justify-center font-semibold shrink-0">
            {initial}
          </div>
        )}
      </div>
    </div>
  );
}

export default React.memo(Navbar);
