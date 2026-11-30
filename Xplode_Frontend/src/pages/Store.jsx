import { useEffect, useMemo, useState } from "react";
import { fetchStoreData, readStoreData, storeDataIsRefreshing } from "../utils/storeData";
import { StoreHero, StoreDrawer, WishlistShowcase } from "../components/StoreShowcase";
import StoreFooter from "../components/StoreFooter";
import LoadingIndicator from "../components/LoadingIndicator";
import { getUserFavorite } from "../utils/addToLibrary";
import { storeSectionsFallback } from "../utils/storeSectionsFallback";
import { useAuthToken } from "../utils/auth";
import "./store.css";

const sectionPlaceholders = [
  { id: "trending", title: "Trending Games" },
  { id: "new", title: "New Releases" },
  { id: "action", title: "Action Games" },
  { id: "rpg", title: "RPG Games" },
  { id: "multiplayer", title: "Online Multiplayer Games" },
  { id: "adventure", title: "Adventure Games" },
  { id: "strategy", title: "Strategy Games" },
];

function DrawerPlaceholder({ title }) {
  return <section className="store-section" aria-label={`${title} loading`} aria-busy="true"><h2>{title}</h2><div className="store-drawer store-skeleton-drawer" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <div key={index} className={`store-drawer-card store-skeleton${index === 0 ? " is-active" : ""}`} />)}</div></section>;
}

function ShowcasePlaceholder({ title }) {
  return <section className="store-section" aria-label={`${title} loading`} aria-busy="true"><h2>{title}</h2><div className="wishlist-grid" aria-hidden="true"><div className="wishlist-card store-skeleton" /><div className="wishlist-card store-skeleton" /></div></section>;
}

export default function Store() {
  const token = useAuthToken();
  const [games, setGames] = useState(() => readStoreData("home") || []);
  const [heroGames, setHeroGames] = useState(() => readStoreData("hero") || (readStoreData("home") || []).filter((game) => game.category === "sliders"));
  const [heroLoading, setHeroLoading] = useState(() => readStoreData("hero") === null && readStoreData("home") === null);
  const [heroError, setHeroError] = useState(false);
  const [sections, setSections] = useState(() => readStoreData("sections") || []);
  const [earlySections, setEarlySections] = useState(() => Object.fromEntries(sectionPlaceholders.flatMap(({ id }) => {
    const cached = readStoreData(id === "trending" ? "trending" : `row:${id}`);
    return cached ? [[id, cached[0] || null]] : [];
  })));
  const [favorites, setFavorites] = useState([]);
  const [sectionsError, setSectionsError] = useState(false);
  const [sectionsLoading, setSectionsLoading] = useState(() => !readStoreData("sections"));
  const [favoritesLoading, setFavoritesLoading] = useState(() => !!token);
  const [loading, setLoading] = useState(() => !readStoreData("home"));
  const [error, setError] = useState(false);
  const visibleSections = useMemo(() => sectionsError ? storeSectionsFallback(games) : sections, [games, sections, sectionsError]);

  useEffect(() => {
    let active = true;
    let refreshTimer;
    let rowTimer;
    let completeSectionsArrived = false;
    let homeArrived = false;
    let homeFailed = false;
    let heroFailed = false;
    const hadHome = readStoreData("home") !== null;
    const hadHero = readStoreData("hero") !== null;
    const hadSections = readStoreData("sections") !== null;
    fetchStoreData("home").then((data) => {
      homeArrived = true;
      if (active) { setGames(data); setError(false); setHeroGames(data.filter((game) => game.category === "sliders")); setHeroLoading(false); setHeroError(false); }
    }).catch((err) => {
      console.error("Failed to fetch games:", err);
      homeFailed = true;
      if (active && !hadHome) {
        setError(true);
        if (!hadHero && heroFailed) { setHeroError(true); setHeroLoading(false); }
      }
    }).finally(() => { if (active) setLoading(false); });
    if (!hadHero && !hadHome) {
      fetchStoreData("hero").then((data) => {
        if (active && !homeArrived) { setHeroGames(data); setHeroLoading(false); setHeroError(false); }
      }).catch(() => {
        heroFailed = true;
        if (active && homeFailed) { setHeroError(true); setHeroLoading(false); }
      });
    }
    if (!hadSections) {
      fetchStoreData("trending").then((data) => {
        if (active && !completeSectionsArrived) setEarlySections((previous) => ({ ...previous, trending: data[0] || null }));
      }).catch(() => {});
      // Give a prepared backend snapshot a chance to arrive before requesting rows.
      rowTimer = setTimeout(() => {
        if (!active || completeSectionsArrived) return;
        for (const { id } of sectionPlaceholders) {
          if (id === "trending") continue;
          fetchStoreData(`row:${id}`).then((data) => {
            if (active && !completeSectionsArrived) setEarlySections((previous) => ({ ...previous, [id]: data[0] || null }));
          }).catch(() => {});
        }
      }, 150);
    }
    const loadSections = (initial = false) => {
      fetchStoreData("sections").then((data) => {
        if (!active) return;
        completeSectionsArrived = true;
        clearTimeout(rowTimer);
        setSections(data);
        setSectionsError(false);
        if (storeDataIsRefreshing("sections")) refreshTimer = setTimeout(() => loadSections(), 10000);
      }).catch(() => {
        if (active && initial && !hadSections) setSectionsError(true);
        if (active && !initial) refreshTimer = setTimeout(() => loadSections(), 10000);
      }).finally(() => { if (active && initial) setSectionsLoading(false); });
    };
    loadSections(true);
    return () => { active = false; clearTimeout(refreshTimer); clearTimeout(rowTimer); };
  }, []);

  useEffect(() => {
    let active = true;
    setFavorites([]);
    if (!token) { setFavoritesLoading(false); return () => { active = false; }; }
    setFavoritesLoading(true);
    getUserFavorite().then((items) => { if (active) setFavorites(Array.isArray(items) ? items : []); }).catch(() => {}).finally(() => { if (active) setFavoritesLoading(false); });
    return () => { active = false; };
  }, [token]);

  const sliderGames = heroGames;
  const hasModernWarfare4 = sliderGames.some((game) => Number(game.steam_appid) === 4435490);
  const hasPhantomBladeZero = sliderGames.some((game) => Number(game.steam_appid) === 4115450);
  const hasPragmata = sliderGames.some((game) => Number(game.steam_appid) === 3357650);
  const featured = sliderGames.filter((game) => {
    const id = Number(game.steam_appid);
    return !(hasModernWarfare4 && id === 3595270) && !(hasPhantomBladeZero && id === 2322010) && !(hasPragmata && id === 1091500);
  });
  const wishlistGames = favorites.map((favorite) => {
    const match = games.find((game) => Number(game.steam_appid) === Number(favorite.steam_appid));
    return match ? {
      ...favorite,
      ...match,
      description: match.description?.trim() ? match.description : favorite.description,
      short_description: match.short_description?.trim() ? match.short_description : favorite.short_description,
      genres: match.genres?.length ? match.genres : favorite.genres,
    } : favorite;
  });
  const featuredCandidates = [
    ...[4115450, 4435490, 3357650, 2358720].map((id) => games.find((game) => Number(game.steam_appid) === id && game.category === "sliders") || games.find((game) => Number(game.steam_appid) === id)).filter(Boolean),
    ...featured,
    ...games,
  ].filter((game) => game.steam_appid);
  const featuredCards = featuredCandidates.filter((game, index) => featuredCandidates.findIndex((candidate) => Number(candidate.steam_appid) === Number(game.steam_appid)) === index);
  const sectionsPending = sectionsLoading || (sectionsError && loading);
  const displayedSections = sectionsPending ? sectionPlaceholders : visibleSections;
  const featuredShowcase = loading ? <ShowcasePlaceholder title="Featured Games" /> : <WishlistShowcase title="Featured Games" games={featuredCards} deferArtwork />;
  const wishlistShowcase = favoritesLoading ? <ShowcasePlaceholder title="Your Wishlist" /> : <WishlistShowcase games={wishlistGames} deferArtwork />;
  return <main className="store-page">
      {heroLoading ? <div className="store-loading"><LoadingIndicator label="Loading store" /></div> : heroError ? <p className="store-message" role="alert">Could not load featured games. Please try again.</p> : <StoreHero games={featured} />}
      <div className="store-content">
        {displayedSections.map((section, index) => <div key={section.id}>
          {index === 2 && featuredShowcase}
          {sectionsPending ? (earlySections[section.id]?.games?.length ? <StoreDrawer title={earlySections[section.id].title} games={earlySections[section.id].games} deferArtwork /> : earlySections[section.id] === null ? null : <DrawerPlaceholder title={section.title} />) : <StoreDrawer title={section.title} games={section.games} deferArtwork />}
          {section.id === "rpg" && wishlistShowcase}
        </div>)}
        {displayedSections.length < 3 && featuredShowcase}
        {!displayedSections.some((section) => section.id === "rpg") && wishlistShowcase}
        {!sectionsPending && sectionsError && !visibleSections.length && <p className="store-message" role="alert">Could not load game sections right now.</p>}
        {!loading && !error && !games.length && <p className="store-message">No games are available right now.</p>}
        <StoreFooter />
      </div>
  </main>;
}
