import * as THREE from 'three';
import * as xb from 'xrblocks';
import { streamChatCompletion, synthesizeSpeech } from '../services/geminiClient.ts';
import { beaconStore } from '../state/beaconStore.ts';

export class BeaconSpatialScene extends xb.Script {
  private hemiLight?: THREE.HemisphereLight;
  private dirLight?: THREE.DirectionalLight;

  private beaconGroup?: THREE.Group;
  private coreCrystal?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private ringPrimary?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private ringSecondary?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private ringTertiary?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private plinth?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  private assistantCard?: xb.UICard;
  private workspaceCard?: xb.UICard;
  private overlay?: xb.UIOverlay;

  private responseText?: xb.UIText;
  private metricsText?: xb.UIText;
  private statusText?: xb.UIText;
  private briefButton?: xb.UIButton;
  private speakButton?: xb.UIButton;

  private latestBrief =
    'BEACON Spatial Command Center ready. Select "Briefing" to ask Gemini 4 Hydrogen for a live workspace status brief.';
  private pulseTime = 0;
  private busyBrief = false;
  private storeUnsub?: () => void;
  private activeAudio?: HTMLAudioElement;

  init(): void {
    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 2.4);
    this.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.8);
    this.dirLight.position.set(1.5, 3.5, 2.0);
    this.add(this.dirLight);

    this.buildBeaconHologram();
    this.buildSpatialCards();

    this.storeUnsub = beaconStore.subscribe(() => {
      this.syncMetricsFromStore();
    });
    this.syncMetricsFromStore();

    setTimeout(() => {
      try {
        const report = xb.ui.validate();
        if (report.issues.length > 0) {
          console.warn('BEACON Spatial UI validation issues:', report.issues);
        }
      } catch {
        // layout validator optional before first XR frame
      }
    }, 300);
  }

  private buildBeaconHologram(): void {
    this.beaconGroup = new THREE.Group();
    this.beaconGroup.name = 'BEACON Core Tower';
    this.beaconGroup.position.set(0, 1.42, -1.25);
    this.beaconGroup.xb = { manipulation: true };

    const coreGeo = new THREE.OctahedronGeometry(0.11, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.2,
      roughness: 0.15,
      metalness: 0.75,
    });
    this.coreCrystal = new THREE.Mesh(coreGeo, coreMat);
    this.beaconGroup.add(this.coreCrystal);

    const ringGeo1 = new THREE.TorusGeometry(0.18, 0.008, 16, 64);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.85,
    });
    this.ringPrimary = new THREE.Mesh(ringGeo1, ringMat1);
    this.ringPrimary.rotation.x = Math.PI * 0.35;
    this.beaconGroup.add(this.ringPrimary);

    const ringGeo2 = new THREE.TorusGeometry(0.22, 0.006, 16, 64);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.8,
    });
    this.ringSecondary = new THREE.Mesh(ringGeo2, ringMat2);
    this.ringSecondary.rotation.y = Math.PI * 0.4;
    this.beaconGroup.add(this.ringSecondary);

    const ringGeo3 = new THREE.TorusGeometry(0.25, 0.004, 12, 64);
    const ringMat3 = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.7,
    });
    this.ringTertiary = new THREE.Mesh(ringGeo3, ringMat3);
    this.ringTertiary.rotation.z = Math.PI * 0.25;
    this.beaconGroup.add(this.ringTertiary);

    const plinthGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.05, 32);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x172238,
      roughness: 0.4,
      metalness: 0.8,
    });
    this.plinth = new THREE.Mesh(plinthGeo, plinthMat);
    this.plinth.position.y = -0.24;
    this.beaconGroup.add(this.plinth);

    this.add(this.beaconGroup);
  }

  private buildSpatialCards(): void {
    this.responseText = new xb.UIText({
      text: this.latestBrief,
      style: {
        fontSize: 16,
        lineHeight: 1.35,
        padding: 12,
        backgroundColor: '#0f172a',
        borderRadius: 12,
        minHeight: 140,
        overflow: 'hidden',
      },
    });

    this.briefButton = new xb.UIButton({
      label: 'Briefing',
      icon: 'auto_awesome',
      style: { flexGrow: 1 },
      onClick: () => void this.runSpatialBriefing(),
    });

    this.speakButton = new xb.UIButton({
      label: 'Speak',
      icon: 'volume_up',
      style: { flexGrow: 1 },
      onClick: () => void this.speakLatestBrief(),
    });

    this.assistantCard = new xb.UICard({
      size: { width: 0.62, height: 'auto' },
      manipulation: true,
      edge: true,
      style: { flexDirection: 'column', gap: 14, padding: 18 },
      children: [
        new xb.UIText({
          text: 'BEACON AI COMMAND',
          style: { fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
        }),
        this.responseText,
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 10 },
          children: [this.briefButton, this.speakButton],
        }),
        new xb.UIButton({
          label: 'Open 2D Workspace',
          icon: 'dashboard',
          style: { width: '100%' },
          onClick: () => beaconStore.setUiMode('workspace'),
        }),
      ],
    });
    this.assistantCard.name = 'BEACON AI Command Card';
    this.assistantCard.position.set(-0.66, 1.46, -1.16);
    this.assistantCard.rotation.y = 0.24;
    this.add(this.assistantCard);

    this.metricsText = new xb.UIText({
      text: 'Loading workspace telemetry...',
      style: {
        fontSize: 16,
        lineHeight: 1.45,
        padding: 12,
        backgroundColor: '#0f172a',
        borderRadius: 12,
        whiteSpace: 'pre-line',
      },
    });

    const lightSlider = new xb.UISlider({
      ariaLabel: 'Spatial ambient light',
      min: 20,
      max: 100,
      step: 5,
      value: 70,
      style: { width: '100%', height: 38 },
      onInput: (val: number) => {
        if (this.hemiLight) this.hemiLight.intensity = (val / 100) * 3.2;
      },
    });

    this.workspaceCard = new xb.UICard({
      size: { width: 0.58, height: 'auto' },
      manipulation: true,
      edge: true,
      style: { flexDirection: 'column', gap: 14, padding: 18 },
      children: [
        new xb.UIText({
          text: 'WORKSPACE PULSE',
          style: { fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
        }),
        this.metricsText,
        new xb.UIText({
          text: 'Ambient Illumination',
          style: { fontSize: 15, opacity: 0.78 },
        }),
        lightSlider,
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 10 },
          children: [
            new xb.UIButton({
              label: 'Chat',
              icon: 'chat',
              style: { flexGrow: 1 },
              onClick: () => {
                beaconStore.setNav('chat');
                beaconStore.setUiMode('workspace');
              },
            }),
            new xb.UIButton({
              label: 'Knowledge',
              icon: 'folder',
              style: { flexGrow: 1 },
              onClick: () => {
                beaconStore.setNav('knowledge');
                beaconStore.setUiMode('workspace');
              },
            }),
          ],
        }),
      ],
    });
    this.workspaceCard.name = 'BEACON Workspace Pulse Card';
    this.workspaceCard.position.set(0.66, 1.46, -1.16);
    this.workspaceCard.rotation.y = -0.24;
    this.add(this.workspaceCard);

    this.statusText = new xb.UIText({
      text: 'BEACON Spatial Mode — Drag panel edges to move, pinch or click controls.',
      pointerEvents: 'none',
      style: { fontSize: 16, textAlign: 'center', opacity: 0.85 },
    });

    this.overlay = new xb.UIOverlay({
      style: {
        width: 660,
        position: 'absolute',
        left: '50%',
        bottom: 24,
        transform: { translateX: '-50%' },
        flexDirection: 'column',
        gap: 8,
      },
      children: [new xb.UIExitButton(), this.statusText],
    });
    this.overlay.name = 'BEACON Spatial Overlay';
    this.add(this.overlay);
  }

  private syncMetricsFromStore(): void {
    if (!this.metricsText) return;
    const s = beaconStore.state;
    const activeAgent = beaconStore.getActiveAgent();
    this.metricsText.text = [
      `Agent: ${activeAgent.name}`,
      `Model: ${s.defaultModel}`,
      `Projects: ${s.projects.length}  |  Tasks: ${s.tasks.length}`,
      `Knowledge Docs: ${s.knowledgeDocs.length}  |  Crawls: ${s.crawlJobs.length}`,
      `Account: ${s.user ? s.user.email || 'Signed In' : 'Local Session'}`,
    ].join('\n');
  }

  private async runSpatialBriefing(): Promise<void> {
    if (this.busyBrief || !this.responseText || !this.briefButton) return;
    this.busyBrief = true;
    this.briefButton.disabled = true;
    this.latestBrief = 'Synthesizing live briefing with Gemini 4 Hydrogen...';
    this.responseText.text = this.latestBrief;

    const s = beaconStore.state;
    let out = '';
    try {
      await streamChatCompletion({
        model: 'gemini-4-hydrogen',
        messages: [
          {
            role: 'user',
            content: `Give a crisp 3-sentence spatial executive summary of the current BEACON workspace: ${s.projects.length} projects, ${s.knowledgeDocs.length} indexed knowledge documents, ${s.tasks.length} workflows, active agent "${beaconStore.getActiveAgent().name}".`,
          },
        ],
        onDelta: (delta) => {
          out += delta;
          if (this.responseText) {
            this.responseText.text = out.slice(0, 420);
          }
        },
      });
      this.latestBrief = out || 'Briefing ready.';
      void beaconStore.logAudit('spatial.brief', 'Spatial XR', 'Generated 3D spatial briefing', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.latestBrief = `Unable to reach Gemini: ${msg}`;
      if (this.responseText) this.responseText.text = this.latestBrief;
    } finally {
      this.busyBrief = false;
      this.briefButton.disabled = false;
    }
  }

  private async speakLatestBrief(): Promise<void> {
    if (!this.speakButton || !this.latestBrief) return;
    this.speakButton.disabled = true;
    try {
      const { audioDataUrl } = await synthesizeSpeech({
        text: this.latestBrief.slice(0, 800),
        voiceName: 'Kore',
        style: 'Executive, clear, composed',
      });
      this.activeAudio?.pause();
      this.activeAudio = new Audio(audioDataUrl);
      await this.activeAudio.play();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (this.statusText) this.statusText.text = `TTS notice: ${msg}`;
    } finally {
      this.speakButton.disabled = false;
    }
  }

  update(): void {
    const dt = xb.getDeltaTime();
    const active = this.busyBrief || beaconStore.state.isStreaming;
    const speed = active ? 2.8 : 0.85;
    this.pulseTime += dt * speed;

    if (this.coreCrystal) {
      this.coreCrystal.rotation.y += dt * (active ? 2.2 : 0.65);
      this.coreCrystal.position.y = Math.sin(this.pulseTime) * 0.025;
      this.coreCrystal.material.emissiveIntensity = active
        ? 1.4 + Math.sin(this.pulseTime * 2) * 0.5
        : 0.9 + Math.sin(this.pulseTime) * 0.2;
    }
    if (this.ringPrimary) {
      this.ringPrimary.rotation.z += dt * (active ? 1.8 : 0.45);
    }
    if (this.ringSecondary) {
      this.ringSecondary.rotation.x -= dt * (active ? 1.4 : 0.35);
    }
    if (this.ringTertiary) {
      this.ringTertiary.rotation.y += dt * (active ? 1.1 : 0.25);
    }
  }

  dispose(): void {
    this.storeUnsub?.();
    this.activeAudio?.pause();
    const meshes = [
      this.coreCrystal,
      this.ringPrimary,
      this.ringSecondary,
      this.ringTertiary,
      this.plinth,
    ];
    for (const mesh of meshes) {
      mesh?.geometry.dispose();
      mesh?.material.dispose();
    }
  }
}
