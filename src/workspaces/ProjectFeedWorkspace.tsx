import React, { useEffect, useMemo, useState } from 'react';
import type { MediaItem, ReferenceItem, SceneWallState, ShotPrompt, StoryBible } from '../types';
import {
  collectProjectFeedImages,
  PROJECT_FEED_SOURCE_LABELS,
  type ProjectFeedImage,
  type ProjectFeedSource,
} from '../services/projectFeed';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  GridIcon,
  ImageIcon,
  ListIcon,
  MaximizeIcon,
  SearchIcon,
  XIcon,
} from '../components/icons';

interface ProjectFeedWorkspaceProps {
  projectName: string;
  storyBible: StoryBible;
  mediaItems?: MediaItem[];
  shotPrompts?: ShotPrompt[];
  references?: ReferenceItem[];
  sceneWall?: SceneWallState | null;
  onOpenShot?: (shotNumber: number) => void;
  onOpenReference?: (referenceId: string) => void;
}

type SourceFilter = 'all' | ProjectFeedSource;
type FeedLayout = 'grid' | 'list';

const ProjectFeedWorkspace: React.FC<ProjectFeedWorkspaceProps> = ({
  projectName,
  storyBible,
  mediaItems = [],
  shotPrompts = [],
  references = [],
  sceneWall,
  onOpenShot,
  onOpenReference,
}) => {
  const images = useMemo(() => collectProjectFeedImages({
    storyBible,
    mediaItems,
    shotPrompts,
    references,
    sceneWall,
  }), [mediaItems, references, sceneWall, shotPrompts, storyBible]);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<SourceFilter>('all');
  const [layout, setLayout] = useState<FeedLayout>('grid');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState('');

  const filteredImages = useMemo(() => {
    const query = search.trim().toLowerCase();
    return images.filter((image) => {
      if (source !== 'all' && image.source !== source) return false;
      if (!query) return true;
      return [
        image.name,
        image.detail,
        image.description,
        image.prompt,
        image.generatedBy,
        PROJECT_FEED_SOURCE_LABELS[image.source],
      ].some((value) => value?.toLowerCase().includes(query));
    });
  }, [images, search, source]);

  const selected = filteredImages.find((image) => image.id === selectedId) || null;
  const lightboxImage = filteredImages.find((image) => image.id === lightboxId) || null;
  const lightboxIndex = lightboxImage ? filteredImages.findIndex((image) => image.id === lightboxImage.id) : -1;

  useEffect(() => {
    if (selectedId && !images.some((image) => image.id === selectedId)) setSelectedId(null);
    if (lightboxId && !images.some((image) => image.id === lightboxId)) setLightboxId(null);
  }, [images, lightboxId, selectedId]);

  useEffect(() => {
    if (!lightboxId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxId(null);
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      setLightboxId((currentId) => {
        const currentIndex = filteredImages.findIndex((image) => image.id === currentId);
        if (currentIndex < 0 || filteredImages.length === 0) return null;
        const nextIndex = (currentIndex + direction + filteredImages.length) % filteredImages.length;
        setSelectedId(filteredImages[nextIndex].id);
        return filteredImages[nextIndex].id;
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredImages, lightboxId]);

  const openImage = (image: ProjectFeedImage) => {
    setSelectedId(image.id);
    setLightboxId(image.id);
    setCopyStatus('');
  };

  const selectSource = (nextSource: SourceFilter) => {
    setSource(nextSource);
    setSelectedId(null);
    setLightboxId(null);
    setCopyStatus('');
  };

  const copyImageLink = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.url);
      setCopyStatus('Link copied');
    } catch {
      setCopyStatus('Could not copy link');
    }
  };

  const counts = useMemo(() => images.reduce<Record<ProjectFeedSource, number>>((result, image) => {
    result[image.source] += 1;
    return result;
  }, { storyboard: 0, concept: 0, library: 0, moodboard: 0, scene: 0, marketing: 0 }), [images]);

  return (
    <div className={`project-feed project-feed--${layout}`} data-automation-id="project-feed">
      <section className="project-feed__browser" aria-label="Project image feed">
        <header className="project-feed__header">
          <div className="project-feed__project">
            <ImageIcon className="project-feed__project-icon" />
            <span>{projectName}</span>
            <span className="project-feed__project-count">{images.length}</span>
          </div>
          <div className="project-feed__header-actions">
            <div className="project-feed__layout" role="group" aria-label="Feed layout">
              <button type="button" className={layout === 'list' ? 'is-active' : ''} onClick={() => setLayout('list')} aria-label="List view" aria-pressed={layout === 'list'} title="List view">
                <ListIcon />
              </button>
              <button type="button" className={layout === 'grid' ? 'is-active' : ''} onClick={() => setLayout('grid')} aria-label="Grid view" aria-pressed={layout === 'grid'} title="Grid view">
                <GridIcon />
              </button>
            </div>
            <button type="button" className="project-feed__copy" onClick={() => void copyImageLink()} disabled={!selected} title={selected ? 'Copy selected image link' : 'Select an image to copy its link'}>
              Copy link
            </button>
          </div>
        </header>

        <div className="project-feed__filters">
          <label className="project-feed__search">
            <SearchIcon />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search all project images" aria-label="Search project images" />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search"><XIcon /></button>}
          </label>
          <select value={source} onChange={(event) => selectSource(event.target.value as SourceFilter)} aria-label="Filter image source">
            <option value="all">All sources · {images.length}</option>
            {(Object.keys(PROJECT_FEED_SOURCE_LABELS) as ProjectFeedSource[]).map((sourceId) => (
              <option key={sourceId} value={sourceId}>{PROJECT_FEED_SOURCE_LABELS[sourceId]} · {counts[sourceId]}</option>
            ))}
          </select>
        </div>

        <div className="project-feed__scroll">
          {filteredImages.length > 0 ? (
            <div className="project-feed__grid" role="list">
              {filteredImages.map((image) => (
                <button
                  type="button"
                  role="listitem"
                  key={image.id}
                  className={`project-feed__tile ${selected?.id === image.id ? 'is-selected' : ''}`}
                  onClick={() => { setSelectedId(image.id); setCopyStatus(''); }}
                  onDoubleClick={() => openImage(image)}
                  title={`${image.name} · ${image.detail}`}
                  data-feed-image-id={image.id}
                >
                  <span className="project-feed__frame">
                    <img src={image.url} alt={image.name} loading="lazy" draggable={false} />
                    <span className="project-feed__source">{PROJECT_FEED_SOURCE_LABELS[image.source]}</span>
                    <span className="project-feed__expand" onClick={(event) => { event.stopPropagation(); openImage(image); }} role="button" aria-label={`Open ${image.name} full screen`} tabIndex={0} onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        openImage(image);
                      }
                    }}>
                      <MaximizeIcon />
                    </span>
                  </span>
                  <span className="project-feed__tile-caption">
                    <strong>{image.name}</strong>
                    <small>{image.detail}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="project-feed__empty">
              <ImageIcon />
              <h3>{images.length === 0 ? 'Your project feed is ready' : 'No matching images'}</h3>
              <p>{images.length === 0 ? 'Storyboard frames, concepts, generated images, moodboards and marketing art will appear here automatically.' : 'Try another search or choose a different source.'}</p>
              {(search || source !== 'all') && <button type="button" onClick={() => { setSearch(''); selectSource('all'); }}>Clear filters</button>}
            </div>
          )}
        </div>
        <footer className="project-feed__footer">
          <span>{filteredImages.length} of {images.length} images</span>
          <span>{copyStatus || 'Double-click an image for full view'}</span>
        </footer>
      </section>

      <aside className="project-feed__inspector" aria-label="Image details">
        <header className="project-feed__inspector-header">
          <div>
            <span className="project-feed__eyebrow">Project feed</span>
            <h2>{selected ? 'Image details' : 'All images'}</h2>
          </div>
          {selected && <button type="button" onClick={() => setSelectedId(null)} aria-label="Close image details" title="Back to overview"><XIcon /></button>}
        </header>

        <div className="project-feed__inspector-scroll">
          {selected ? (
            <div className="project-feed__details">
              <button type="button" className="project-feed__preview" onClick={() => openImage(selected)} title="Open full view">
                <img src={selected.url} alt={selected.name} />
                <span><MaximizeIcon /> Full view</span>
              </button>
              <div className="project-feed__details-heading">
                <span>{PROJECT_FEED_SOURCE_LABELS[selected.source]}</span>
                <h3>{selected.name}</h3>
                <p>{selected.detail}</p>
              </div>
              <dl className="project-feed__facts">
                <div><dt>Collection</dt><dd>{PROJECT_FEED_SOURCE_LABELS[selected.source]}</dd></div>
                {selected.generatedBy && <div><dt>Model</dt><dd>{selected.generatedBy}</dd></div>}
                {selected.createdAt && <div><dt>Created</dt><dd>{new Date(selected.createdAt).toLocaleString()}</dd></div>}
                {selected.description && <div><dt>Context</dt><dd>{selected.description}</dd></div>}
                {selected.prompt && <div><dt>Prompt</dt><dd className="project-feed__prompt">{selected.prompt}</dd></div>}
              </dl>
              <div className="project-feed__detail-actions">
                <button type="button" className="project-feed__primary-action" onClick={() => openImage(selected)}><MaximizeIcon /> Full view</button>
                <a href={selected.url} download={selected.name} className="project-feed__secondary-action"><DownloadIcon /> Download</a>
                {selected.shotNumber && onOpenShot && <button type="button" className="project-feed__secondary-action" onClick={() => onOpenShot(selected.shotNumber!)}>Open shot</button>}
                {selected.referenceId && onOpenReference && <button type="button" className="project-feed__secondary-action" onClick={() => onOpenReference(selected.referenceId!)}>Open concept</button>}
              </div>
            </div>
          ) : (
            <div className="project-feed__overview">
              <p>Browse every frame and reference in this project. Select an image to inspect its source, prompt and versions.</p>
              <div className="project-feed__collections">
                {(Object.keys(PROJECT_FEED_SOURCE_LABELS) as ProjectFeedSource[]).map((sourceId) => {
                  const collectionImages = images.filter((image) => image.source === sourceId);
                  if (collectionImages.length === 0) return null;
                  return (
                    <section key={sourceId} className="project-feed__collection">
                      <button type="button" onClick={() => selectSource(sourceId)}>
                        <span>{PROJECT_FEED_SOURCE_LABELS[sourceId]}</span>
                        <span>{collectionImages.length}</span>
                      </button>
                      <div>
                        {collectionImages.slice(0, 8).map((image) => (
                          <button type="button" key={image.id} onClick={() => setSelectedId(image.id)} title={image.name}>
                            <img src={image.url} alt="" loading="lazy" />
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
              {images.length === 0 && <div className="project-feed__overview-empty"><ImageIcon /><span>No project images yet</span></div>}
            </div>
          )}
        </div>
      </aside>

      {lightboxImage && (
        <div className="project-feed__lightbox" role="dialog" aria-modal="true" aria-label={`${lightboxImage.name} full view`} onClick={() => setLightboxId(null)}>
          <header onClick={(event) => event.stopPropagation()}>
            <div><strong>{lightboxImage.name}</strong><span>{lightboxImage.detail} · {lightboxIndex + 1} of {filteredImages.length}</span></div>
            <a href={lightboxImage.url} download={lightboxImage.name} aria-label="Download image" title="Download"><DownloadIcon /></a>
            <button type="button" onClick={() => setLightboxId(null)} aria-label="Close full view"><XIcon /></button>
          </header>
          <button type="button" className="project-feed__lightbox-image" onClick={(event) => event.stopPropagation()} onDoubleClick={() => setLightboxId(null)} aria-label="Full-size project image">
            <img src={lightboxImage.url} alt={lightboxImage.name} />
          </button>
          {filteredImages.length > 1 && (
            <>
              <button type="button" className="project-feed__lightbox-prev" onClick={(event) => {
                event.stopPropagation();
                const nextIndex = (lightboxIndex - 1 + filteredImages.length) % filteredImages.length;
                setLightboxId(filteredImages[nextIndex].id);
                setSelectedId(filteredImages[nextIndex].id);
              }} aria-label="Previous image"><ChevronLeftIcon /></button>
              <button type="button" className="project-feed__lightbox-next" onClick={(event) => {
                event.stopPropagation();
                const nextIndex = (lightboxIndex + 1) % filteredImages.length;
                setLightboxId(filteredImages[nextIndex].id);
                setSelectedId(filteredImages[nextIndex].id);
              }} aria-label="Next image"><ChevronRightIcon /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ProjectFeedWorkspace;
