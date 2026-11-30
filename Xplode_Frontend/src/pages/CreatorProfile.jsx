import { Navigate, useParams } from "react-router-dom";
import { creatorStreamPath } from "../utils/creatorStreamPath";

// Preserve previously shared creator-profile links after moving profiles to streams.
export default function CreatorProfile() {
  const { creatorId } = useParams();
  return <Navigate to={creatorStreamPath(creatorId)} replace />;
}
