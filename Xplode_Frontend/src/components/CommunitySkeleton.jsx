function Bone({ className = "" }) {
  return <span className={`community-skeleton ${className}`} />;
}

export function SidebarSkeleton() {
  return <div className="community-skeleton-sidebar" role="status" aria-label="Loading list">{Array.from({ length: 4 }, (_, index) => <div className="community-skeleton-person" key={index}><Bone className="community-skeleton-avatar" /><span className="community-skeleton-lines"><Bone className="community-skeleton-line" /><Bone className="community-skeleton-line short" /></span></div>)}</div>;
}

export function FeedSkeleton() {
  return <div className="community-skeleton-feed" role="status" aria-label="Loading feed">{Array.from({ length: 12 }, (_, index) => <div className="community-skeleton-post" key={index}><div className="community-skeleton-person"><Bone className="community-skeleton-avatar" /><span className="community-skeleton-lines"><Bone className="community-skeleton-line" /><Bone className="community-skeleton-line short" /></span></div><Bone className="community-skeleton-line community-skeleton-post-line" /><Bone className="community-skeleton-line medium" /><Bone className="community-skeleton-actions" /></div>)}</div>;
}

export function LiveCreatorsSkeleton() {
  return <div className="community-skeleton-live" role="status" aria-label="Loading live creators">{Array.from({ length: 5 }, (_, index) => <div className="community-skeleton-live-item" key={index}><Bone className="community-skeleton-live-avatar" /><Bone className="community-skeleton-line" /></div>)}</div>;
}

export function CommunityRowsSkeleton() {
  return <div role="status" aria-label="Loading communities"><section className="community-featured-games"><div className="community-featured-games-heading"><h2>Featured communities</h2></div><div className="community-featured-games-track community-skeleton-track"><Bone className="community-skeleton-wide" /><Bone className="community-skeleton-wide" /></div></section><section className="community-featured-games"><div className="community-featured-games-heading"><h2>Action games</h2></div><div className="community-featured-games-track community-skeleton-track">{Array.from({ length: 6 }, (_, index) => <Bone key={index} className="community-skeleton-poster" />)}</div></section><section className="community-featured-games"><div className="community-featured-games-heading"><h2>Trending communities</h2></div><div className="community-featured-games-track community-skeleton-track"><Bone className="community-skeleton-wide" /><Bone className="community-skeleton-wide" /></div></section></div>;
}
