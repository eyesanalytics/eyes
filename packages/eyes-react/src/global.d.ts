import type { EyesConfig, EyesContract, IdentifyTraits, TrackOptions } from 'eyes-types';

declare global {
    interface Window {
        Eyes?: {
            init(config: EyesConfig): EyesContract;
            track(
                name: string,
                props?: Record<string, string | number | boolean>,
                options?: TrackOptions,
            ): void;
            page(props?: Record<string, string | number | boolean>): void;
            flush(): Promise<void>;
            shutdown(): Promise<void>;
            consent(): void;
            revokeConsent(): void;
            optOut(): void;
            optIn(): void;
            identify(traits: IdentifyTraits): void;
            /** Missing from a copy of the tracker script from before it existed. */
            reset?(): void;
        };
    }
}
