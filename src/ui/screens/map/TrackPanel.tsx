/**
 * Trajet : enregistrer sa marche (trace sur la carte), revenir au départ
 * (en ligne droite ou en suivant la trace à l'envers), retrouver ses
 * trajets et les partager en fichier GPX.
 */
import {
  Circle as Dot,
  Route,
  Share2,
  Square,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Position } from '../../../device/location';
import { distanceAndBearing, type LatLon } from '../../../geo/geoConverter';
import {
  gpxToTrack,
  returnGuide,
  trackDistance,
  trackToGpx,
  TrackRepository,
  type Track,
} from '../../../geo/tracks';
import { formatDistance } from '../../../geo/waypoints';
import { Button, Chip, Notice, Panel } from '../../components/controls';
import { useSession } from '../../session';
import { colors, space, text } from '../../theme';
import {
  startRecording,
  stopRecording,
  useTrackRecorder,
} from '../../trackRecorder';
import { useLoader } from '../../useLoader';
import { NavArrow } from './markers';

export const TRACK_COLOR = '#7C3AED';

function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60000));
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

function fileName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${base || 'trajet'}.gpx`;
}

/** Flèche vers le point visé, orientée par la boussole si elle répond. */
function GuideArrow(props: { here: LatLon; target: LatLon }) {
  const { compass } = useSession();
  const [heading, setHeading] = useState<number | null>(null);
  const [declination, setDeclination] = useState<number | null>(null);
  useEffect(() => compass.watch(r => setHeading(r.heading)), [compass]);
  const { latitude, longitude } = props.here;
  useEffect(() => {
    let live = true;
    compass
      .declination(latitude, longitude)
      .then(d => live && setDeclination(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [compass, latitude, longitude]);
  const bearing = distanceAndBearing(props.here, props.target).bearing;
  const angle =
    heading !== null && declination !== null
      ? bearing - (heading + declination)
      : bearing;
  return <NavArrow angle={angle} size={120} color={colors.success} />;
}

export function TrackPanel(props: {
  here: Position | null;
  locate: () => Promise<Position | null>;
  locating: boolean;
  /** Trajet affiché sur la carte (hors enregistrement). */
  shown: Track | null;
  onShow: (track: Track | null) => void;
}) {
  const { db, location, files } = useSession();
  const tracks = useMemo(() => new TrackRepository(db), [db]);
  const recorder = useTrackRecorder();
  const { data, reload } = useLoader(() => tracks.list());
  const [guide, setGuide] = useState<'line' | 'trace' | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Liste à jour quand un point est gardé ou l'enregistrement s'arrête.
  const savedPoints = recorder.points.length;
  useEffect(() => {
    void reload();
  }, [savedPoints, recorder.recording, reload]);

  const active: { name: string; points: LatLon[] } | null = recorder.recording
    ? { name: recorder.name, points: recorder.points }
    : props.shown;
  const here: LatLon | null = recorder.recording
    ? recorder.last ?? props.here
    : props.here;
  const back =
    guide !== null && active !== null && here !== null
      ? returnGuide(active.points, here, guide)
      : null;

  const first = recorder.points[0]?.t;
  const last = recorder.points[recorder.points.length - 1]?.t;

  const share = async (id: string) => {
    const track = await tracks.get(id);
    if (!track) {
      return;
    }
    try {
      const saved = await files.saveText(
        fileName(track.name),
        'application/gpx+xml',
        trackToGpx(track),
      );
      setNotice(
        saved
          ? {
              tone: 'ok',
              message: `« ${track.name} » enregistré en fichier GPX : envoyez-le à votre foyer, il s’importe dans Fenrir.`,
            }
          : null,
      );
    } catch (e) {
      setNotice({
        tone: 'error',
        message: e instanceof Error ? e.message : String(e),
      });
    }
  };

  const importGpx = async () => {
    try {
      const raw = await files.openText();
      if (raw === null) {
        return;
      }
      const parsed = gpxToTrack(raw);
      const id = await tracks.save(parsed);
      await reload();
      const track = await tracks.get(id);
      props.onShow(track);
      setNotice({
        tone: 'ok',
        message: `« ${parsed.name} » importé (${formatDistance(
          trackDistance(parsed.points),
        )}), affiché sur la carte.`,
      });
    } catch (e) {
      setNotice({
        tone: 'error',
        message: e instanceof Error ? e.message : String(e),
      });
    }
  };

  return (
    <Panel title="Trajet" right={<Route color={TRACK_COLOR} size={20} />}>
      {notice ? <Notice tone={notice.tone} message={notice.message} /> : null}

      {recorder.recording ? (
        <>
          <Text style={text.body}>
            Enregistrement : {formatDistance(trackDistance(recorder.points))}
            {first !== undefined && last !== undefined
              ? ` · ${duration(last - first)}`
              : ''}
          </Text>
          {recorder.points.length === 0 ? (
            <Text style={text.subtle}>Recherche du GPS…</Text>
          ) : null}
          {recorder.error ? (
            <Text style={text.subtle}>GPS : {recorder.error}</Text>
          ) : null}
          <Button
            variant="danger"
            icon={Square}
            label="Arrêter et garder le trajet"
            onPress={() => {
              stopRecording();
              setGuide(null);
              setNotice({
                tone: 'ok',
                message: `« ${recorder.name} » gardé dans « Mes trajets ».`,
              });
            }}
          />
        </>
      ) : (
        <>
          <Button
            variant="primary"
            icon={Dot}
            label="Enregistrer mon trajet"
            disabled={!location.available}
            onPress={() => {
              setNotice(null);
              props.onShow(null);
              startRecording(location, tracks);
            }}
          />
          <Text style={text.subtle}>
            {location.available
              ? 'Une mesure GPS toutes les 5 secondes, sans réseau, tant que Fenrir reste ouvert. La trace est gardée dans le coffre.'
              : 'GPS indisponible sur cet appareil.'}
          </Text>
        </>
      )}

      {active !== null && active.points.length > 0 ? (
        guide === null ? (
          <Button
            icon={Undo2}
            label={
              recorder.recording
                ? 'Retour au départ'
                : `Revenir au départ de « ${active.name} »`
            }
            onPress={() => {
              setGuide('line');
              if (!recorder.recording) {
                props.locate().catch(() => undefined);
              }
            }}
          />
        ) : (
          <View style={styles.guide}>
            <View style={styles.row}>
              <Chip
                label="En ligne droite"
                selected={guide === 'line'}
                onPress={() => setGuide('line')}
              />
              <Chip
                label="Par mon trajet"
                selected={guide === 'trace'}
                onPress={() => setGuide('trace')}
              />
            </View>
            {back && here ? (
              <View style={styles.center}>
                <GuideArrow here={here} target={back.target} />
                <Text style={styles.distance}>
                  {back.remaining < 15
                    ? 'Vous y êtes'
                    : formatDistance(back.remaining)}
                </Text>
                <Text style={[text.subtle, styles.centerText]}>
                  {guide === 'line'
                    ? 'À vol d’oiseau. Téléphone à plat : la flèche suit la boussole.'
                    : 'En suivant le trajet à l’envers, vers le point de la trace le plus proche.'}
                </Text>
              </View>
            ) : (
              <Text style={text.subtle}>
                Position inconnue : « Mesurer ma position ».
              </Text>
            )}
            <View style={styles.row}>
              {!recorder.recording ? (
                <Button
                  compact
                  label={
                    props.locating ? 'Recherche du GPS…' : 'Mesurer ma position'
                  }
                  disabled={props.locating}
                  onPress={() => {
                    props.locate().catch(() => undefined);
                  }}
                />
              ) : null}
              <Button
                compact
                variant="ghost"
                label="Fermer le guidage"
                onPress={() => setGuide(null)}
              />
            </View>
          </View>
        )
      ) : null}

      <Text style={[text.label, styles.title]}>Mes trajets</Text>
      {(data ?? []).length === 0 ? (
        <Text style={text.subtle}>Aucun trajet enregistré.</Text>
      ) : null}
      {(data ?? []).map(t => {
        const isShown = props.shown?.id === t.id;
        const isLive = recorder.recording && recorder.id === t.id;
        return (
          <View key={t.id} style={styles.track}>
            <Text style={text.body} numberOfLines={2}>
              {t.name}
            </Text>
            <Text style={text.subtle}>
              {formatDistance(t.distanceM)}
              {isLive ? ' · en cours' : ''}
            </Text>
            {isLive ? null : confirm === t.id ? (
              <View style={styles.row}>
                <Button
                  compact
                  variant="danger"
                  label="Supprimer ce trajet"
                  onPress={() => {
                    setConfirm(null);
                    if (isShown) {
                      props.onShow(null);
                    }
                    void tracks.remove(t.id).then(reload);
                  }}
                />
                <Button
                  compact
                  variant="ghost"
                  label="Annuler"
                  onPress={() => setConfirm(null)}
                />
              </View>
            ) : (
              <View style={styles.row}>
                <Button
                  compact
                  variant={isShown ? 'primary' : 'secondary'}
                  icon={Route}
                  label={isShown ? 'Affiché' : 'Afficher'}
                  accessibilityLabel={`${isShown ? 'Masquer' : 'Afficher'} « ${
                    t.name
                  } » sur la carte`}
                  onPress={() => {
                    setGuide(null);
                    if (isShown) {
                      props.onShow(null);
                    } else {
                      void tracks.get(t.id).then(props.onShow);
                    }
                  }}
                />
                {files.available ? (
                  <Button
                    compact
                    icon={Share2}
                    label="GPX"
                    accessibilityLabel={`Partager « ${t.name} » en fichier GPX`}
                    onPress={() => {
                      void share(t.id);
                    }}
                  />
                ) : null}
                <Button
                  compact
                  variant="ghost"
                  icon={Trash2}
                  label="Supprimer"
                  accessibilityLabel={`Supprimer « ${t.name} »`}
                  onPress={() => setConfirm(t.id)}
                />
              </View>
            )}
          </View>
        );
      })}
      {files.available ? (
        <Button
          icon={Upload}
          label="Importer un trajet (GPX)"
          onPress={() => {
            void importGpx();
          }}
        />
      ) : null}
      <Text style={text.subtle}>
        Les trajets restent sur ce téléphone. Pour les donner au foyer : « GPX
        », puis envoyez le fichier ; il s’importe ici.
      </Text>
    </Panel>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  guide: { gap: space.m },
  center: { alignItems: 'center', gap: space.s },
  centerText: { textAlign: 'center' },
  distance: { ...text.value, fontSize: 32, color: colors.text },
  title: { marginTop: space.s },
  track: {
    gap: space.xs,
    paddingVertical: space.s,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
