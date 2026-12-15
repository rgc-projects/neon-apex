const REST = 0.5;

/** One sample per physics step. The brake input applies to the entire interval. */
export class PracticeTimers {
  state: 'idle' | 'armed' | 'running' | 'done' = 'idle';
  brakeState: 'idle' | 'armed' | 'braking' | 'done' = 'idle';
  t100: number | null = null;
  t200: number | null = null;
  t300: number | null = null;
  t400m: number | null = null;
  trap400Kmh: number | null = null;
  brakeDist100: number | null = null;
  private elapsed = 0;
  private distance = 0;
  private brakeDistance = 0;

  step(dt: number, ds: number, prev: number, speed: number, brake: boolean): void {
    if (dt <= 0) return;
    const dv = speed - prev;
    if (prev < REST || speed < REST) this.state = 'armed';
    if (this.state === 'armed' && prev < REST && speed >= REST) {
      const launch = (REST - prev) / dv;
      this.elapsed = -launch * dt;
      this.distance = -launch * ds;
      this.t100 = this.t200 = this.t300 = this.t400m = this.trap400Kmh = null;
      this.state = 'running';
    }
    if (this.state === 'running') {
      if (this.t100 === null && prev < 100 && speed >= 100) this.t100 = this.elapsed + dt * (100 - prev) / dv;
      if (this.t200 === null && prev < 200 && speed >= 200) this.t200 = this.elapsed + dt * (200 - prev) / dv;
      if (this.t300 === null && prev < 300 && speed >= 300) this.t300 = this.elapsed + dt * (300 - prev) / dv;
      if (this.t400m === null && ds > 0 && this.distance + ds >= 400) {
        const crossing = (400 - this.distance) / ds;
        this.t400m = this.elapsed + dt * crossing;
        this.trap400Kmh = prev + dv * crossing;
      }
      this.elapsed += dt;
      this.distance += ds;
      if (this.t400m !== null && this.t300 !== null) this.state = 'done';
    }

    if (this.brakeState !== 'braking' && Math.max(prev, speed) >= 102) this.brakeState = 'armed';
    if (this.brakeState === 'armed' && prev > 100 && speed <= 100) {
      if (!brake) {
        this.brakeState = 'idle';
        return;
      }
      this.brakeDist100 = null;
      this.brakeDistance = -ds * (100 - prev) / dv;
      this.brakeState = 'braking';
    }
    if (this.brakeState === 'braking') {
      if (!brake) {
        this.brakeState = 'idle';
      } else if (speed <= REST && prev > REST) {
        this.brakeDist100 = this.brakeDistance + ds * (REST - prev) / dv;
        this.brakeState = 'done';
      } else this.brakeDistance += ds;
    }
  }
}
