import { useLocation } from "react-router-dom";
import SearchResults from "./SearchResults";

export default function SearchPage() {
  const { search } = useLocation();
  const query = new URLSearchParams(search).get("q");
  return <div className="search-page-scroll">
    <div className="search-page-content"><SearchResults query={query} /></div>
  </div>;
}
