const AnimCueBridge = (() => {
    const SLOT_KEY = 'animcue_participant';
    const BONE_KEY = 'animcue_bone_name';
    const CAMERA_KEY = 'animcue_camera';

    function isAvailable() {
        if (typeof Plugins !== 'undefined') {
            const list = Array.isArray(Plugins.all) ? Plugins.all : (Array.isArray(Plugins.installed) ? Plugins.installed : []);
            const p = list.find(item => item && item.id === 'animcue_studio');
            if (p && !p.disabled && p.installed !== false) return true;
        }
        return getParticipantRoots().length > 0;
    }

    function getParticipantRoots() {
        if (typeof Outliner === 'undefined' || !Array.isArray(Outliner.root)) return [];
        if (typeof Group === 'undefined') return [];
        return Outliner.root.filter(node => node instanceof Group && Boolean(node[SLOT_KEY]?.role));
    }

    function getParticipantOfNode(node) {
        let cur = node;
        while (cur && cur !== 'root') {
            if (typeof Group !== 'undefined' && cur instanceof Group && cur.parent === 'root' && cur[SLOT_KEY]?.role) {
                return cur;
            }
            cur = cur.parent;
        }
        return null;
    }

    function getRoleOfNode(node) {
        const root = getParticipantOfNode(node);
        return root ? String(root[SLOT_KEY].role) : 'primary';
    }

    function isCameraNode(node) {
        let cur = node;
        while (cur && cur !== 'root') {
            if (cur && cur[CAMERA_KEY]) return true;
            cur = cur.parent;
        }
        return false;
    }

    function listParticipants() {
        const list = [{role: 'primary', type: 'primary', id: 'primary', rigMode: 'auto', group: null}];
        for (const root of getParticipantRoots()) {
            const slot = root[SLOT_KEY];
            list.push({
                role: String(slot.role),
                type: String(slot.type || 'model'),
                id: String(slot.id || ''),
                rigMode: String(slot.rigMode || 'auto'),
                group: root
            });
        }
        return list;
    }

    /**
     * Collect every Locator in the project tagged with its owning AnimCue participant role.
     * Supports disambiguating identically named locators (e.g. two participants both having `right_hand`).
     */
    function listParticipantLocators() {
        if (typeof Locator === 'undefined' || !Array.isArray(Locator.all)) return [];
        const entries = [];
        for (const loc of Locator.all) {
            if (!loc || isCameraNode(loc)) continue;
            const participantGroup = getParticipantOfNode(loc);
            const role = participantGroup ? String(participantGroup[SLOT_KEY].role) : 'primary';
            entries.push({
                uuid: loc.uuid,
                name: loc.name,
                role,
                participantGroup,
                locator: loc,
                qualifiedName: role === 'primary' ? loc.name : `${role}::${loc.name}`
            });
        }
        return entries;
    }

    /**
     * Resolve a particle data_point's target Locator (and optional owning bone Group)
     * honoring explicit participant ownership (`participantRole` / `locatorUuid`) stored in KeyframeStore
     * or `role::locator` notation while preserving native `dp.locator` string compatibility.
     */
    function resolveLocatorForBinding(dp, bindingMeta) {
        if (!dp) return {locator: null, role: 'primary', participantGroup: null, boneGroup: null};
        const rawLoc = typeof dp.locator === 'string' ? dp.locator.trim() : '';
        let wantedRole = bindingMeta?.participantRole ? String(bindingMeta.participantRole).trim() : '';
        let wantedUuid = bindingMeta?.locatorUuid ? String(bindingMeta.locatorUuid).trim() : '';
        let wantedName = rawLoc;

        // Also support inline `role::locator` shorthand if authored directly
        if (rawLoc.includes('::')) {
            const parts = rawLoc.split('::');
            if (parts.length === 2 && parts[0] && parts[1]) {
                if (!wantedRole) wantedRole = parts[0].trim();
                wantedName = parts[1].trim();
            }
        }

        const allLocs = listParticipantLocators();

        // 1. Exact UUID match (survives renames and duplicate locator names across participants)
        if (wantedUuid) {
            const byUuid = allLocs.find(e => e.uuid === wantedUuid);
            if (byUuid && (!wantedName || byUuid.name === wantedName)) {
                return {
                    locator: byUuid.locator,
                    role: byUuid.role,
                    participantGroup: byUuid.participantGroup,
                    boneGroup: byUuid.locator.parent instanceof Group ? byUuid.locator.parent : null
                };
            }
        }

        // 2. Role + name match
        if (wantedRole && wantedName) {
            const byRoleAndName = allLocs.find(e => e.role === wantedRole && e.name === wantedName);
            if (byRoleAndName) {
                return {
                    locator: byRoleAndName.locator,
                    role: byRoleAndName.role,
                    participantGroup: byRoleAndName.participantGroup,
                    boneGroup: byRoleAndName.locator.parent instanceof Group ? byRoleAndName.locator.parent : null
                };
            }
            // Fallback: find a bone in that participant with matching animcue_bone_name or name
            const partRoot = wantedRole === 'primary'
                ? null
                : getParticipantRoots().find(g => g[SLOT_KEY]?.role === wantedRole);
            if (typeof Group !== 'undefined' && Array.isArray(Group.all)) {
                const matchingBone = Group.all.find(g => {
                    if (!g || isCameraNode(g)) return false;
                    const gRole = getRoleOfNode(g);
                    if (gRole !== wantedRole) return false;
                    const rawBone = g[BONE_KEY] || g.name;
                    return rawBone === wantedName || g.name === wantedName;
                });
                if (matchingBone) {
                    return {
                        locator: null,
                        role: wantedRole,
                        participantGroup: partRoot || null,
                        boneGroup: matchingBone
                    };
                }
            }
        }

        // 3. Plain name lookup (prefer primary participant first when unattributed)
        if (wantedName) {
            const primaryMatch = allLocs.find(e => e.role === 'primary' && e.name === wantedName);
            const anyMatch = primaryMatch || allLocs.find(e => e.name === wantedName);
            if (anyMatch) {
                return {
                    locator: anyMatch.locator,
                    role: anyMatch.role,
                    participantGroup: anyMatch.participantGroup,
                    boneGroup: anyMatch.locator.parent instanceof Group ? anyMatch.locator.parent : null
                };
            }
        }

        return {locator: null, role: wantedRole || 'primary', participantGroup: null, boneGroup: null};
    }

    /**
     * Detect whether two or more participants share identically named locators.
     */
    function findAmbiguousLocatorNames() {
        const byName = new Map();
        for (const entry of listParticipantLocators()) {
            if (!byName.has(entry.name)) byName.set(entry.name, []);
            byName.get(entry.name).push(entry);
        }
        const collisions = [];
        for (const [name, entries] of byName.entries()) {
            if (entries.length > 1) {
                collisions.push({name, entries});
            }
        }
        return collisions;
    }

    /**
     * Snapshot & restore helper for AnimCue scene roundtrip:
     * AnimCue's `importSceneDocument` currently restores bone tracks & timeline scripts
     * without restoring `particle_effects`. This helper exports/re-imports particle_effects
     * plus participant locator ownership cleanly onto an AnimCue scene JSON document.
     */
    function exportParticleTracksForScene(project, animation) {
        const anim = animation || (typeof Animation !== 'undefined' ? Animation.selected : null);
        if (!anim?.animators?.effects) return null;
        const kfs = Array.isArray(anim.animators.effects.particle) ? anim.animators.effects.particle : [];
        if (!kfs.length) return null;

        const state = typeof KeyframeStore !== 'undefined' ? KeyframeStore.getState(project, false) : null;
        const track = {};
        const participantBindings = {};

        for (const kf of kfs.slice().sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0))) {
            const timeKey = String(Number((Number(kf.time) || 0).toFixed(4)));
            const points = (kf.data_points || []).map((dp, dpIdx) => {
                const bKey = KeyframeStore.makeBindingKey(anim.uuid, kf.uuid, dpIdx);
                const meta = state?.bindingMeta?.get(bKey);
                const out = {
                    effect: dp.effect || '',
                    locator: dp.locator || '',
                    pre_effect_script: dp.script || '',
                    file: dp.file || ''
                };
                if (meta?.participantRole && meta.participantRole !== 'primary') {
                    out.participant_role = meta.participantRole;
                    participantBindings[`${timeKey}#${dpIdx}`] = {
                        participantRole: meta.participantRole,
                        locatorUuid: meta.locatorUuid || ''
                    };
                }
                return out;
            });
            if (points.length) {
                if (!track[timeKey]) {
                    track[timeKey] = points.length === 1 ? points[0] : points;
                } else {
                    const existing = Array.isArray(track[timeKey]) ? track[timeKey] : [track[timeKey]];
                    track[timeKey] = existing.concat(points);
                }
            }
        }
        return {
            particle_effects: track,
            participant_bindings: participantBindings
        };
    }

    function importParticleTracksIntoAnimation(project, animation, particleEffectsTrack) {
        if (!animation || !particleEffectsTrack || typeof particleEffectsTrack !== 'object') return 0;
        if (!animation.animators) animation.animators = {};
        if (!animation.animators.effects && typeof EffectAnimator !== 'undefined') {
            animation.animators.effects = new EffectAnimator(animation);
        }
        const effects = animation.animators?.effects;
        if (!effects || typeof effects.addKeyframe !== 'function') return 0;

        let count = 0;
        for (const [timeKey, payload] of Object.entries(particleEffectsTrack)) {
            const time = Number(timeKey);
            if (!Number.isFinite(time)) continue;
            const list = Array.isArray(payload) ? payload : [payload];
            const dataPoints = [];
            const roles = [];
            for (const item of list) {
                if (!item || typeof item !== 'object') continue;
                dataPoints.push({
                    effect: item.effect || '',
                    locator: item.locator || '',
                    script: item.pre_effect_script ?? item.script ?? '',
                    file: item.file || ''
                });
                roles.push(item.participant_role || '');
            }
            if (!dataPoints.length) continue;
            const kf = effects.addKeyframe({
                channel: 'particle',
                time,
                data_points: dataPoints
            });
            if (kf && typeof KeyframeStore !== 'undefined') {
                roles.forEach((role, dpIdx) => {
                    if (role) {
                        const resolved = resolveLocatorForBinding(dataPoints[dpIdx], {participantRole: role});
                        KeyframeStore.setBindingMeta(project, animation.uuid, kf.uuid, dpIdx, {
                            participantRole: role,
                            locatorUuid: resolved.locator?.uuid || ''
                        });
                    }
                });
            }
            count += dataPoints.length;
        }
        return count;
    }

    function getStatus() {
        const participants = listParticipants();
        const collisions = findAmbiguousLocatorNames();
        return {
            available: isAvailable(),
            participantCount: Math.max(0, participants.length - 1),
            participants: participants.map(p => ({role: p.role, type: p.type, id: p.id, rigMode: p.rigMode})),
            ambiguousLocatorNames: collisions.map(c => c.name)
        };
    }

    return {
        SLOT_KEY,
        BONE_KEY,
        isAvailable,
        getParticipantRoots,
        getParticipantOfNode,
        getRoleOfNode,
        listParticipants,
        listParticipantLocators,
        resolveLocatorForBinding,
        findAmbiguousLocatorNames,
        exportParticleTracksForScene,
        importParticleTracksIntoAnimation,
        getStatus
    };
})();
