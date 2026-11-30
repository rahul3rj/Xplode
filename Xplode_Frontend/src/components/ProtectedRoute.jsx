import { Navigate, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { useAuthToken } from '../utils/auth';

const ProtectedRoute = ({ children }) => {
  const token = useAuthToken();
  const location = useLocation();
  const context = useOutletContext();
  return token ? (children || <Outlet context={context} />) : <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
};

export default ProtectedRoute
