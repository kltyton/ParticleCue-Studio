const PalBridge = (() => {
    const FALLBACK_BEND_HELPERS = {
        torso: 'torso_bend',
        right_arm: 'right_arm_bend',
        left_arm: 'left_arm_bend',
        right_leg: 'right_leg_bend',
        left_leg: 'left_leg_bend'
    };
    const FALLBACK_DRAGONCORE_MAP = {
        torso: 'Body_Upper',
        torso_bend: 'Body_Lower',
        right_arm: 'Right_Arm_Upper',
        right_arm_bend: 'Right_Arm_Lower',
        left_arm: 'Left_Arm_Upper',
        left_arm_bend: 'Left_Arm_Lower',
        right_leg: 'Right_Leg_Upper',
        right_leg_bend: 'Right_Leg_Lower',
        left_leg: 'Left_Leg_Upper',
        left_leg_bend: 'Left_Leg_Lower'
    };

    let palApi = null;
    let listenersInstalled = false;
    const cleanups = [];

    function syncApiFromGlobal() {
        const api = globalThis.PalBendPlayerToolsAPI;
        if (api && typeof api === 'object' && Number(api.apiVersion) >= 1) {
            palApi = api;
            return palApi;
        }
        palApi = null;
        return null;
    }

    function installListeners() {
        if (listenersInstalled) return;
        listenersInstalled = true;
        syncApiFromGlobal();

        const onReady = (ev) => {
            if (ev?.api && Number(ev.api.apiVersion) >= 1) {
                palApi = ev.api;
            } else {
                syncApiFromGlobal();
            }
            if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                ParticleCuePanel.refresh();
            }
        };
        const onUnloaded = () => {
            palApi = null;
            if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                ParticleCuePanel.refresh();
            }
        };

        if (typeof Blockbench !== 'undefined' && typeof Blockbench.on === 'function') {
            Blockbench.on('pal_bend_player_tools_ready', onReady);
            Blockbench.on('pal_bend_player_tools_unloaded', onUnloaded);
            cleanups.push(
                () => Blockbench.removeListener('pal_bend_player_tools_ready', onReady),
                () => Blockbench.removeListener('pal_bend_player_tools_unloaded', onUnloaded)
            );
        }
    }

    function uninstallListeners() {
        if (!listenersInstalled) return;
        listenersInstalled = false;
        while (cleanups.length) {
            try { cleanups.pop()(); } catch (_err) {}
        }
        palApi = null;
    }

    function getApi() {
        return palApi || syncApiFromGlobal();
    }

    function isAvailable() {
        return Boolean(getApi());
    }

    function normalizeBoneName(name) {
        const api = getApi();
        if (api && typeof api.normalizeBoneName === 'function') {
            try {
                return api.normalizeBoneName(name) || String(name || '');
            } catch (_err) {}
        }
        const raw = String(name || '').trim();
        for (const [canonical, dcName] of Object.entries(FALLBACK_DRAGONCORE_MAP)) {
            if (dcName.toLowerCase() === raw.toLowerCase()) return canonical;
        }
        return raw.toLowerCase();
    }

    function getBendHelperMap() {
        const api = getApi();
        return (api && api.bendHelperBones && typeof api.bendHelperBones === 'object')
            ? api.bendHelperBones
            : FALLBACK_BEND_HELPERS;
    }

    function detectProjectPalRig(scopeGroup) {
        if (typeof Group === 'undefined' || !Array.isArray(Group.all)) {
            return {isPalRig: false, preset: 'none', bendBones: {}};
        }
        const groups = scopeGroup
            ? Group.all.filter(g => g && typeof g.isChildOf === 'function' && g.isChildOf(scopeGroup))
            : Group.all;
        const helperNames = new Set(Object.values(getBendHelperMap()));
        const bendBones = {};
        let isDragoncore = false;

        for (const g of groups) {
            const raw = g.animcue_bone_name || g.name || '';
            const norm = normalizeBoneName(raw);
            if (helperNames.has(norm)) {
                bendBones[norm] = g;
            }
            if (Object.values(FALLBACK_DRAGONCORE_MAP).some(dc => dc.toLowerCase() === raw.toLowerCase())) {
                isDragoncore = true;
            }
        }

        const isPalRig = Object.keys(bendBones).length > 0
            || Boolean(typeof Project !== 'undefined' && Project?.pal_bend_player_tools_rig);
        const preset = !isPalRig
            ? 'none'
            : (isDragoncore || Project?.pal_bend_player_tools_rig === 'dragoncore' ? 'dragoncore' : 'player');

        return {isPalRig, preset, bendBones};
    }

    /**
     * Resolve exact world position and world quaternion for a particle keyframe binding,
     * coordinating both AnimCue multi-participant locator ownership and PAL bent bone hierarchy!
     *
     * When a locator sits under a PAL bend helper bone (e.g. `right_arm_bend` / `Right_Arm_Lower`)
     * or when a keyframe targets a PAL bone name directly, this ensures world matrix updates are
     * propagated down the full bent hierarchy before sampling world position & quaternion.
     */
    function resolveWorldPose(dp, bindingMeta) {
        if (typeof THREE === 'undefined') {
            return {locator: null, boneGroup: null, position: null, quaternion: null, role: 'primary', viaPalBend: false};
        }

        const resolved = typeof AnimCueBridge !== 'undefined'
            ? AnimCueBridge.resolveLocatorForBinding(dp, bindingMeta)
            : {
                locator: dp?.locator && typeof Locator !== 'undefined'
                    ? Locator.all.find(l => l.name === dp.locator) || null
                    : null,
                role: 'primary',
                participantGroup: null,
                boneGroup: null
            };

        let targetObj3D = resolved.locator?.mesh || null;
        let boneGroup = resolved.boneGroup || null;
        let viaPalBend = false;

        // Check if locator's ancestor is a PAL bend helper bone
        if (resolved.locator) {
            let cur = resolved.locator.parent;
            const helpers = new Set(Object.values(getBendHelperMap()));
            while (cur && cur !== 'root') {
                const raw = cur.animcue_bone_name || cur.name || '';
                if (helpers.has(normalizeBoneName(raw))) {
                    viaPalBend = true;
                    break;
                }
                cur = cur.parent;
            }
        }

        // If no Locator matched by name, check whether dp.locator names a PAL bend bone or canonical player bone
        if (!targetObj3D && dp?.locator) {
            const rawLoc = String(dp.locator).includes('::')
                ? String(dp.locator).split('::').pop().trim()
                : String(dp.locator).trim();
            const normTarget = normalizeBoneName(rawLoc);
            const rigInfo = detectProjectPalRig(resolved.participantGroup || null);

            if (rigInfo.bendBones[normTarget]?.mesh) {
                boneGroup = rigInfo.bendBones[normTarget];
                targetObj3D = boneGroup.mesh;
                viaPalBend = true;
            } else if (rigInfo.bendBones[getBendHelperMap()[normTarget]]?.mesh) {
                // If targeting e.g. `right_arm` on a bent rig without explicit locator, follow bend helper when bent
                const helperGroup = rigInfo.bendBones[getBendHelperMap()[normTarget]];
                boneGroup = helperGroup;
                targetObj3D = helperGroup.mesh;
                viaPalBend = true;
            } else if (boneGroup?.mesh) {
                targetObj3D = boneGroup.mesh;
            }
        }

        if (!targetObj3D) {
            return {
                locator: resolved.locator,
                boneGroup,
                position: new THREE.Vector3(0, 0, 0),
                quaternion: new THREE.Quaternion(),
                role: resolved.role,
                viaPalBend: false
            };
        }

        // Force world matrix sync along the ancestor chain (critical for PAL bend helper transforms)
        if (typeof Canvas !== 'undefined' && Canvas?.scene) {
            Canvas.scene.updateMatrixWorld(true);
        }
        targetObj3D.updateMatrixWorld(true);

        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        targetObj3D.getWorldPosition(position);
        targetObj3D.getWorldQuaternion(quaternion);

        return {
            locator: resolved.locator,
            boneGroup,
            position,
            quaternion,
            role: resolved.role,
            viaPalBend
        };
    }

    /**
     * Compile & validate a PAL / Emotecraft `.emote.json`-compatible `particle_effects` track
     * matching `pal_bend_player_tools.js:2845` and `LumenFX/PalKeyframeBridge.java`.
     */
    function buildEmoteParticleEffects(animation) {
        const anim = animation || (typeof Animation !== 'undefined' ? Animation.selected : null);
        if (!anim?.animators?.effects) return {};
        const kfs = Array.isArray(anim.animators.effects.particle) ? anim.animators.effects.particle : [];
        const sorted = kfs.slice().sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
        const track = {};

        for (const kf of sorted) {
            const timeSec = Math.max(0, Number(kf.time) || 0);
            const timeKey = String(Number(timeSec.toFixed(4)));
            const entries = (kf.data_points || []).map(dp => {
                const entry = {
                    effect: String(dp.effect || '').trim()
                };
                if (dp.locator && String(dp.locator).trim()) {
                    entry.locator = String(dp.locator).trim();
                }
                if (dp.script && String(dp.script).trim()) {
                    entry.pre_effect_script = String(dp.script).trim();
                }
                return entry;
            }).filter(e => e.effect);

            if (!entries.length) continue;
            if (!track[timeKey]) {
                track[timeKey] = entries.length === 1 ? entries[0] : entries;
            } else {
                const existing = Array.isArray(track[timeKey]) ? track[timeKey] : [track[timeKey]];
                track[timeKey] = existing.concat(entries);
            }
        }
        return track;
    }

    function exportEmoteJsonWithParticles(animation, outputPath) {
        const anim = animation || (typeof Animation !== 'undefined' ? Animation.selected : null);
        if (!anim) throw new Error('No active animation selected for .emote.json export');

        const api = getApi();
        const rig = detectProjectPalRig(null);
        const particleEffects = buildEmoteParticleEffects(anim);

        // Compile standard Bedrock/PAL animation structure with bones + particle_effects
        let bonesPayload = {};
        if (api && typeof api.exportBoneTracks === 'function') {
            try {
                const exported = api.exportBoneTracks(anim.name, null, {preset: rig.preset !== 'none' ? rig.preset : 'player'});
                if (exported && typeof exported === 'object') {
                    bonesPayload = exported.bones || exported;
                }
            } catch (_err) {}
        }

        if (!Object.keys(bonesPayload).length && typeof anim.compileBedrockAnimation === 'function') {
            const compiled = anim.compileBedrockAnimation();
            bonesPayload = compiled?.bones || {};
        }

        const animObj = {
            loop: anim.loop === 'loop' ? true : (anim.loop === 'hold' ? 'hold_on_last_frame' : false),
            animation_length: Number(anim.length) || 0,
            bones: bonesPayload
        };
        if (Object.keys(particleEffects).length) {
            animObj.particle_effects = particleEffects;
        }

        const doc = {
            format_version: '1.8.0',
            animations: {
                [anim.name || 'emote']: animObj
            }
        };
        const text = JSON.stringify(doc, null, 2);
        if (outputPath) {
            Platform.writeTextFile(outputPath, text, Platform.dirname(outputPath));
        }
        return {
            doc,
            text,
            outputPath: outputPath || '',
            particleEventCount: Object.values(particleEffects).reduce((acc, v) => acc + (Array.isArray(v) ? v.length : 1), 0)
        };
    }

    function getStatus() {
        const api = getApi();
        const rig = detectProjectPalRig(null);
        return {
            available: Boolean(api),
            apiVersion: api?.apiVersion || 0,
            pluginVersion: api?.version || '',
            presets: Array.isArray(api?.presets) ? api.presets.slice() : [],
            isPalRig: rig.isPalRig,
            detectedRigPreset: rig.preset,
            bendBoneCount: Object.keys(rig.bendBones).length
        };
    }

    return {
        installListeners,
        uninstallListeners,
        getApi,
        isAvailable,
        normalizeBoneName,
        detectProjectPalRig,
        resolveWorldPose,
        buildEmoteParticleEffects,
        exportEmoteJsonWithParticles,
        getStatus
    };
})();
