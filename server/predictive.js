const MIN_SAMPLE_SPAN_MS = 60_000;

function projectMetric(samples, key, currentValue, horizonMinutes) {
  const points = samples
    .filter((sample) => Number.isFinite(sample[key]))
    .map((sample) => ({ x: sample.timestamp, y: sample[key] }));

  if (points.length < 3 || points[points.length - 1].x - points[0].x < MIN_SAMPLE_SPAN_MS) {
    return null;
  }

  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const numerator = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
  const denominator = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  if (denominator === 0) return null;

  const percentPerMs = numerator / denominator;
  const current = Number.isFinite(currentValue) ? currentValue : points[points.length - 1].y;
  return {
    current: Number(current.toFixed(1)),
    projected: Number(Math.max(0, Math.min(100, current + percentPerMs * horizonMinutes * 60_000)).toFixed(1)),
    changePerMinute: Number((percentPerMs * 60_000).toFixed(2)),
    sampleCount: points.length,
    sampleSpanMinutes: Number(((points[points.length - 1].x - points[0].x) / 60_000).toFixed(1)),
  };
}

export function buildPredictiveAnalysis({ current, samples, tasks, timers, now = Date.now() }) {
  const horizonMinutes = 15;
  const memory = projectMetric(samples, 'memoryUsagePercent', current.memoryUsagePercent, horizonMinutes);
  const cpu = projectMetric(samples, 'cpuUsagePercent', current.cpuUsagePercent, horizonMinutes);
  const pendingTasks = tasks.filter((task) => !task.done);
  const upcomingTimers = timers
    .map((timer) => ({ label: timer.label, secondsRemaining: Math.max(0, Math.ceil((timer.endsAt - now) / 1000)) }))
    .filter((timer) => timer.secondsRemaining <= horizonMinutes * 60)
    .sort((a, b) => a.secondsRemaining - b.secondsRemaining);

  const recommendations = [];
  if (current.memoryUsagePercent >= 90) {
    recommendations.push(`La mémoire est déjà très sollicitée (${current.memoryUsagePercent} %) ; fermer quelques applications peut libérer des ressources.`);
  } else if (!memory) {
    recommendations.push('Historique RAM insuffisant pour produire une projection fiable.');
  } else if (memory.projected >= 85 && memory.changePerMinute > 0) {
    recommendations.push(`La mémoire pourrait atteindre environ ${memory.projected} % d’ici ${horizonMinutes} minutes ; fermer quelques applications pourrait éviter une saturation.`);
  }
  if (current.cpuUsagePercent >= 90) {
    recommendations.push(`Le processeur est actuellement très sollicité (${current.cpuUsagePercent} %).`);
  } else if (!cpu) {
    recommendations.push('Historique processeur insuffisant pour produire une projection fiable.');
  } else if (cpu.projected >= 85 && cpu.changePerMinute > 0) {
    recommendations.push(`La charge processeur pourrait atteindre environ ${cpu.projected} % d’ici ${horizonMinutes} minutes.`);
  }
  if (memory && cpu && recommendations.length === 0) {
    recommendations.push('Aucune hausse préoccupante des ressources n’est prévue à partir des relevés actuels.');
  }

  if (upcomingTimers.length) {
    const timer = upcomingTimers[0];
    recommendations.push(`Le minuteur « ${timer.label} » devrait sonner dans environ ${Math.max(1, Math.ceil(timer.secondsRemaining / 60))} minute(s).`);
  }
  if (pendingTasks.length) {
    recommendations.push(`${pendingTasks.length} tâche(s) restent à faire ; je peux vous aider à les prioriser ou à programmer une pause.`);
  } else {
    recommendations.push('Aucune tâche en attente n’est enregistrée ; indiquez-moi vos prochaines priorités si vous souhaitez un rappel.');
  }

  return {
    generatedAt: new Date(now).toISOString(),
    horizonMinutes,
    sampleCount: samples.length,
    environment: {
      memoryUsagePercent: current.memoryUsagePercent,
      cpuUsagePercent: current.cpuUsagePercent,
      memoryForecast: memory,
      cpuForecast: cpu,
    },
    needs: {
      pendingTaskCount: pendingTasks.length,
      upcomingTimers,
      recommendations,
    },
    limitations: 'Projection indicative fondée uniquement sur les relevés locaux conservés depuis le démarrage du service, les tâches et les minuteurs. Aucun capteur ambiant ni calendrier n’est consulté.',
  };
}
