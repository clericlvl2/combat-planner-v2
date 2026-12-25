import { HOME_DISPATCH_PATH, NotFound } from '@combat-planner/ui';
import { useNavigate } from 'react-router';

export function NotFoundPage() {
  const navigate = useNavigate();
  return <NotFound onHome={() => void navigate(HOME_DISPATCH_PATH)} />;
}
