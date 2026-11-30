import React, { createContext, useContext, useEffect, useState } from "react";
import axios from "../utils/axios";

const SearchContext = createContext();

export const SearchProvider = ({ children }) => {
  const [query, setQuery] = useState("");
  const [filteredGames, setFilteredGames] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [catalogVersion, setCatalogVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setCatalogVersion((version) => version + 1);
    window.addEventListener("xplode:catalog-updated", refresh);
    return () => window.removeEventListener("xplode:catalog-updated", refresh);
  }, []);

  useEffect(() => {
    let active = true;
    const handler = setTimeout(() => {
      if (!query.trim()) {
        setFilteredGames([]);
        setIsLoading(false);
        return;
      }

      const fetchSearch = async () => {
        setIsLoading(true);
        try {
          const res = await axios.get(`/games/search?q=${encodeURIComponent(query)}`);
          if (active) setFilteredGames(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
          console.error("Search error:", err);
          if (active) setFilteredGames([]);
        } finally {
          if (active) setIsLoading(false);
        }
      };

      fetchSearch();
    }, 300);

    return () => { active = false; clearTimeout(handler); };
  }, [query, catalogVersion]);

  return (
    <SearchContext.Provider value={{ query, setQuery, filteredGames, isLoading }}>
      {children}
    </SearchContext.Provider>
  );
};

export const useSearch = () => useContext(SearchContext);
