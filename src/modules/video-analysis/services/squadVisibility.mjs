// Render a copy only. Removing a tag from the stored clip would break the
// original timeline, shared deliveries and the player's history on return.
export function visibleClipTags(clip, isArchived) {
  if (!clip) return clip;
  const visible = player => !isArchived(player);
  const visibleLabel = item => (item?.type || item?.descriptor_type || item?.label_type) !== "player"
    || !isArchived({ playerId: item.value || item.descriptor_value || item.label_value,
      name: item.label || item.descriptor_label || item.label_text });
  const result = { ...clip };
  if (Array.isArray(clip.players)) result.players = clip.players.filter(visible);
  if (Array.isArray(clip.descriptors)) result.descriptors = clip.descriptors.filter(visibleLabel);
  if (Array.isArray(clip.labels)) result.labels = clip.labels.filter(visibleLabel);
  return result;
}

export function visibleAnalysisState(state, isArchived) {
  if (!isArchived) return state;
  const tags = items => items?.map(clip => visibleClipTags(clip, isArchived));
  const library = state.clipLibrary;
  return {
    ...state,
    clips: tags(state.clips),
    clipLibrary: library && {
      ...library,
      analysisResults: tags(library.analysisResults),
      browse: library.browse && { ...library.browse, clips: tags(library.browse.clips) },
    },
    presentation: state.presentation && { ...state.presentation, sourceClips: tags(state.presentation.sourceClips) },
    savedSearches: state.savedSearches?.filter(entry => {
      const ids = (entry.search_json || entry.searchJson || entry.search)?.playerId;
      return !(Array.isArray(ids) ? ids : [ids]).some(isArchived);
    }),
  };
}
