import type { MediaItem, ReferenceItem, SceneWallState, ShotPrompt, StoryBible } from '../types';

export type ProjectFeedSource = 'storyboard' | 'concept' | 'library' | 'moodboard' | 'scene' | 'marketing';

export type ProjectFeedImage = {
  id: string;
  url: string;
  name: string;
  source: ProjectFeedSource;
  detail: string;
  description?: string;
  prompt?: string;
  generatedBy?: string;
  createdAt?: string;
  shotNumber?: number;
  referenceId?: string;
};

export const PROJECT_FEED_SOURCE_LABELS: Record<ProjectFeedSource, string> = {
  storyboard: 'Storyboard',
  concept: 'Characters & Props',
  library: 'Generated & Imported',
  moodboard: 'Moodboard & Style',
  scene: 'Scene Wall',
  marketing: 'Marketing',
};

type CollectProjectFeedImagesInput = {
  mediaItems?: MediaItem[];
  shotPrompts?: ShotPrompt[];
  references?: ReferenceItem[];
  storyBible: StoryBible;
  sceneWall?: SceneWallState | null;
};

export const collectProjectFeedImages = ({
  mediaItems = [],
  shotPrompts = [],
  references = [],
  storyBible,
  sceneWall,
}: CollectProjectFeedImagesInput): ProjectFeedImage[] => {
  const images: ProjectFeedImage[] = [];
  const seenUrls = new Set<string>();

  const add = (id: string, url: string | null | undefined, image: Omit<ProjectFeedImage, 'id' | 'url'>) => {
    const cleanUrl = url?.trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    images.push({ ...image, id, url: cleanUrl });
  };

  const addVersions = (
    idPrefix: string,
    versions: string[] | null | undefined,
    image: Omit<ProjectFeedImage, 'id' | 'url' | 'detail'>,
    detail: (index: number) => string,
  ) => {
    versions?.forEach((url, index) => add(`${idPrefix}-version-${index + 1}`, url, {
      ...image,
      detail: detail(index),
    }));
  };

  [...shotPrompts].sort((a, b) => a.shot - b.shot).forEach((shot, shotIndex) => {
    const id = `shot-${shot.shot || shotIndex + 1}`;
    const name = shot.shotLabel || `Shot ${shot.shot || shotIndex + 1}`;
    const shared = {
      name,
      source: 'storyboard' as const,
      description: shot.sceneSlugline || shot.description,
      prompt: shot.prompt,
      generatedBy: shot.generatedBy,
      shotNumber: shot.shot,
    };
    add(`${id}-frame`, shot.imageUrl, { ...shared, detail: 'Storyboard frame' });
    addVersions(id, shot.imageVersions, shared, (index) => `Storyboard · Version ${index + 1}`);
    add(`${id}-start`, shot.startFrameUrl, { ...shared, detail: 'Start frame' });
    add(`${id}-end`, shot.endFrameUrl, { ...shared, detail: 'End frame' });
    add(`${id}-sketch`, shot.sketchUrl, { ...shared, detail: 'Composition sketch' });
    add(`${id}-pose-source`, shot.openPoseSourceUrl, { ...shared, detail: 'Pose source' });
    add(`${id}-pose`, shot.openPoseReferenceUrl, { ...shared, detail: 'OpenPose reference' });
    shot.contextReferences?.forEach((reference, index) => {
      add(`${id}-context-${reference.id || index}`, reference.imageUrl, {
        ...shared,
        name: reference.name || `${name} context ${index + 1}`,
        detail: `Shot context${reference.tag ? ` · ${reference.tag}` : ''}`,
        description: reference.purpose,
        generatedBy: reference.generatedBy || shot.generatedBy,
      });
    });
    shot.burstFrame?.references?.forEach((reference, index) => {
      add(`${id}-burst-${reference.id || index}`, reference.imageUrl, {
        ...shared,
        name: reference.name || `${name} burst reference ${index + 1}`,
        detail: 'Burst Frame reference',
      });
    });
  });

  references.forEach((reference, referenceIndex) => {
    const id = `reference-${reference.id || referenceIndex}`;
    const name = reference.name || `${reference.type} ${referenceIndex + 1}`;
    const typeLabel = reference.type.charAt(0).toUpperCase() + reference.type.slice(1);
    const shared = {
      name,
      source: 'concept' as const,
      description: reference.description,
      prompt: reference.prompt,
      generatedBy: reference.generatedBy,
      referenceId: reference.id,
    };
    add(`${id}-base`, reference.imageUrl, { ...shared, detail: `${typeLabel} · Base reference` });
    addVersions(id, reference.imageVersions, shared, (index) => `${typeLabel} · Version ${index + 1}`);
    reference.multiAngleMeta?.forEach((angle, index) => {
      add(`${id}-angle-${angle.id || index}`, angle.url, {
        ...shared,
        detail: `${typeLabel} · ${angle.label || `Angle ${index + 1}`}`,
        description: angle.description || reference.description,
      });
    });
    addVersions(`${id}-angle`, reference.multiAngleUrls, shared, (index) => `${typeLabel} · Angle ${index + 1}`);
    Object.entries(reference.turnaroundUrls || {}).forEach(([view, url]) => {
      add(`${id}-turnaround-${view}`, url, { ...shared, detail: `${typeLabel} · ${view} turnaround` });
    });
    reference.expressionSet?.forEach((expression, index) => {
      add(`${id}-expression-${expression.id || index}`, expression.url, {
        ...shared,
        detail: `${typeLabel} · ${expression.label || `Expression ${index + 1}`}`,
      });
    });
    reference.materialSwatches?.forEach((material, index) => {
      add(`${id}-material-${material.id || index}`, material.url, {
        ...shared,
        detail: `${typeLabel} · ${material.label || `Material ${index + 1}`}`,
      });
    });
    add(`${id}-sheet`, reference.characterSheetUrl, { ...shared, detail: `${typeLabel} · Character sheet` });
    addVersions(`${id}-sheet`, reference.characterSheetVersions, shared, (index) => `${typeLabel} · Sheet ${index + 1}`);
    add(`${id}-world-view`, reference.worldViewUrl, { ...shared, detail: `${typeLabel} · World view` });
    add(`${id}-world-panorama`, reference.worldPanoramaUrl, { ...shared, detail: `${typeLabel} · World panorama` });
    add(`${id}-world-thumbnail`, reference.worldThumbnailUrl, { ...shared, detail: `${typeLabel} · World thumbnail` });
    add(`${id}-scale`, reference.scaleReferenceUrl, {
      ...shared,
      detail: `${typeLabel} · Scale reference`,
      description: reference.scaleReferenceNote || reference.description,
    });
    add(`${id}-swimsuit`, reference.swimsuitBaseUrl, { ...shared, detail: `${typeLabel} · Base layer` });

    const creature = reference.creature;
    if (creature) {
      const creatureImages: Array<[string, string | undefined, string]> = [
        ['clay', creature.clayUrl, 'Clay sculpt'],
        ['clay-sheet', creature.claySheetUrl, 'Clay sheet'],
        ['face-source', creature.faceSource, 'Face source'],
        ['face', creature.faceUrl, 'Creature face'],
        ['final', creature.finalUrl, 'Creature final'],
      ];
      creatureImages.forEach(([suffix, url, label]) => add(`${id}-creature-${suffix}`, url, {
        ...shared,
        detail: `${typeLabel} · ${label}`,
        prompt: creature.concept || reference.prompt,
      }));
      creature.materials?.forEach((material, index) => {
        add(`${id}-creature-material-${material.id || index}`, material.url, {
          ...shared,
          detail: `${typeLabel} · ${material.part || material.material || `Material ${index + 1}`}`,
        });
      });
    }

    reference.outfits?.forEach((outfit, outfitIndex) => {
      const outfitId = `${id}-outfit-${outfit.id || outfitIndex}`;
      const outfitShared = {
        ...shared,
        name: `${name} · ${outfit.name || `Outfit ${outfitIndex + 1}`}`,
        description: outfit.description || reference.description,
        prompt: outfit.prompt,
      };
      add(`${outfitId}-base`, outfit.imageUrl, { ...outfitShared, detail: `${typeLabel} · Outfit` });
      outfit.multiAngleMeta?.forEach((angle, angleIndex) => {
        add(`${outfitId}-angle-${angle.id || angleIndex}`, angle.url, {
          ...outfitShared,
          detail: `${typeLabel} · Outfit · ${angle.label || `Angle ${angleIndex + 1}`}`,
        });
      });
      addVersions(`${outfitId}-angle`, outfit.multiAngleUrls, outfitShared, (index) => `${typeLabel} · Outfit angle ${index + 1}`);
      outfit.clothingReferenceUrls?.forEach((url, index) => add(`${outfitId}-clothing-${index}`, url, {
        ...outfitShared,
        detail: `${typeLabel} · Clothing reference ${index + 1}`,
      }));
      outfit.garmentPieces?.forEach((garment, garmentIndex) => {
        const garmentId = `${outfitId}-garment-${garment.id || garmentIndex}`;
        const garmentShared = {
          ...outfitShared,
          name: `${outfitShared.name} · ${garment.name || garment.category}`,
          prompt: garment.prompt || outfit.prompt,
        };
        add(`${garmentId}-image`, garment.imageUrl, { ...garmentShared, detail: `${typeLabel} · ${garment.category}` });
        garment.referenceUrls?.forEach((url, index) => add(`${garmentId}-reference-${index}`, url, {
          ...garmentShared,
          detail: `${typeLabel} · Garment reference ${index + 1}`,
        }));
      });
    });

    reference.ageVariants?.forEach((variant, variantIndex) => {
      const variantShared = {
        ...shared,
        name: `${name} · ${variant.label || `Age ${variant.age}`}`,
        generatedBy: variant.generatedBy || reference.generatedBy,
      };
      const variantId = `${id}-age-${variant.id || variantIndex}`;
      add(`${variantId}-base`, variant.imageUrl, { ...variantShared, detail: `${typeLabel} · Age variant` });
      addVersions(variantId, variant.imageVersions, variantShared, (index) => `${typeLabel} · Age variant ${index + 1}`);
    });
  });

  mediaItems.forEach((item, index) => {
    if (item.type !== 'image') return;
    const shared = {
      name: item.name || `Image ${index + 1}`,
      source: 'library' as const,
      detail: item.source === 'generated' ? 'Generated image' : item.source === 'unsplash' ? 'Unsplash image' : 'Imported image',
      description: item.analysisNotes?.join('\n'),
      prompt: item.prompt,
      generatedBy: item.generatedBy,
    };
    const id = `media-${item.id || index}`;
    add(id, item.url, shared);
    addVersions(id, item.imageVersions, shared, (version) => `Library · Version ${version + 1}`);
  });

  const moodboard = storyBible.categorizedMoodboard;
  const categoryNames = new Map((moodboard?.categories || []).map((category) => [category.id, category.label]));
  moodboard?.items.forEach((item, index) => {
    if ((item.kind && item.kind !== 'image') || !item.url) return;
    add(`moodboard-${item.id || index}`, item.url, {
      name: item.label || `Moodboard image ${index + 1}`,
      source: 'moodboard',
      detail: categoryNames.get(item.categoryId) || 'Moodboard',
      description: item.notes,
      prompt: item.query,
      createdAt: item.createdAt,
    });
  });
  storyBible.moodboard?.forEach((item, index) => {
    add(`legacy-moodboard-${item.id || index}`, item.url, {
      name: item.label || `Moodboard image ${index + 1}`,
      source: 'moodboard',
      detail: 'Moodboard',
    });
  });
  storyBible.styleReferences?.forEach((reference, index) => {
    add(`style-reference-${reference.id || index}`, reference.url, {
      name: reference.label || `Style reference ${index + 1}`,
      source: 'moodboard',
      detail: `Style reference · ${reference.source}`,
    });
  });

  sceneWall?.scenes.forEach((scene, sceneIndex) => {
    const sceneName = scene.sceneCode || `Scene ${scene.sceneNumber || sceneIndex + 1}`;
    add(`scene-${scene.id || sceneIndex}-still`, scene.imageUrl, {
      name: sceneName,
      source: 'scene',
      detail: 'Scene still',
      description: scene.slugline,
      prompt: scene.notes,
    });
    scene.shotCards.forEach((shot, shotIndex) => {
      add(`scene-${scene.id || sceneIndex}-shot-${shot.id || shotIndex}`, shot.imageUrl, {
        name: shot.code || shot.title || `${sceneName} · Shot ${shotIndex + 1}`,
        source: 'scene',
        detail: `${sceneName} · Shot card`,
        description: scene.slugline,
        prompt: shot.notes,
        shotNumber: shot.linkedShotNumber,
      });
    });
  });

  add('project-poster', storyBible.posterUrl, {
    name: `${storyBible.title || 'Project'} poster`,
    source: 'marketing',
    detail: 'Movie poster',
  });
  storyBible.extraAssets?.assets.forEach((asset, index) => {
    const shared = {
      name: asset.name || `Marketing image ${index + 1}`,
      source: 'marketing' as const,
      description: asset.description,
      generatedBy: asset.generatedBy,
      createdAt: asset.createdAt,
    };
    const id = `extra-asset-${asset.id || index}`;
    add(id, asset.imageUrl, { ...shared, detail: asset.category.replace(/_/g, ' ') });
    addVersions(id, asset.imageVersions, shared, (version) => `Marketing · Version ${version + 1}`);
  });

  return images;
};
