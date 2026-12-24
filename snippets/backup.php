<?php
/**
 * Read-only data export for `wp-code-snippets backup`. Install once per site.
 *
 * GET /wp-json/code-snippets-client/v1/backup?prefix=evt returns what the native
 * WordPress export leaves out of the names that start with `evt_`: options, user
 * metadata and taxonomy terms, plus how many entries each post type holds. Only
 * administrators may read it. Locks and credentials stay on the site; the paths
 * of the credentials are listed in `omitted`.
 *
 * Copyright (C) 2026 Ernesto Serrano. SPDX-License-Identifier: GPL-3.0-or-later.
 */
add_action(
	'rest_api_init',
	static function () {
		register_rest_route(
			'code-snippets-client/v1',
			'/backup',
			array(
				'methods'             => 'GET',
				'permission_callback' => static function () {
					return current_user_can( 'manage_options' );
				},
				'args'                => array(
					'prefix' => array(
						'type'     => 'string',
						'pattern'  => '^[a-z][a-z0-9]+$',
						'required' => true,
					),
				),
				'callback'            => static function ( WP_REST_Request $request ) {
					global $wpdb;
					$prefix  = $request['prefix'] . '_';
					$like    = $wpdb->esc_like( $prefix ) . '%';
					$site    = $wpdb->get_blog_prefix();
					$omitted = array();

					// Credentials are recognised by the name of their key, at any depth.
					$clean = static function ( $value, $path, $key ) use ( &$clean, &$omitted ) {
						$words = strtolower( preg_replace( '/(?<=[a-z0-9])(?=[A-Z])/', '_', (string) $key ) );
						if ( false === empty( $value ) && 1 === preg_match( '/(^|[_-])(pass|passwd|password|secret|credentials?|private_?key|api_?key|token)([_-]|$)/', $words ) ) {
							$omitted[] = $path;
							return null;
						}
						if ( true === is_array( $value ) ) {
							foreach ( $value as $name => $item ) {
								$value[ $name ] = $clean( $item, "$path.$name", $name );
							}
						}
						return $value;
					};

					$options = array();
					foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT option_name, option_value FROM $wpdb->options WHERE option_name LIKE %s ORDER BY option_name", $like ) ) as $row ) {
						if ( false === str_ends_with( $row->option_name, '_lock' ) ) {
							$options[ $row->option_name ] = $clean( maybe_unserialize( $row->option_value ), $row->option_name, $row->option_name );
						}
					}

					// On a network, a key without the site prefix is shared by every site:
					// it is only read for the members of this one.
					$user_meta = array();
					$rows      = $wpdb->get_results(
						$wpdb->prepare(
							"SELECT m.user_id, m.meta_key, m.meta_value FROM $wpdb->usermeta m WHERE m.meta_key LIKE %s OR ( m.meta_key LIKE %s AND EXISTS ( SELECT 1 FROM $wpdb->usermeta c WHERE c.user_id = m.user_id AND c.meta_key = %s ) ) ORDER BY m.user_id, m.meta_key",
							$wpdb->esc_like( $site ) . $like,
							$like,
							$site . 'capabilities'
						)
					);
					foreach ( $rows as $row ) {
						$user_meta[] = array(
							'user_id' => (int) $row->user_id,
							'key'     => $row->meta_key,
							'value'   => $clean( maybe_unserialize( $row->meta_value ), "user_meta.$row->user_id.$row->meta_key", $row->meta_key ),
						);
					}

					$terms = array();
					foreach ( get_taxonomies() as $taxonomy ) {
						if ( true === str_starts_with( $taxonomy, $prefix ) ) {
							$terms[ $taxonomy ] = array();
							foreach ( get_terms( array( 'taxonomy' => $taxonomy, 'hide_empty' => false ) ) as $term ) {
								$meta = array();
								foreach ( get_term_meta( $term->term_id ) as $key => $values ) {
									$meta[ $key ] = $clean( array_map( 'maybe_unserialize', $values ), "terms.$taxonomy.$term->term_id.$key", $key );
								}
								$terms[ $taxonomy ][] = $term->to_array() + array( 'meta' => (object) $meta );
							}
						}
					}

					// The same entries as export.php: everything but automatic drafts.
					$post_types = array();
					foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT post_type, COUNT(*) AS total FROM $wpdb->posts WHERE post_type LIKE %s AND post_status != 'auto-draft' GROUP BY post_type ORDER BY post_type", $like ) ) as $row ) {
						$post_types[ $row->post_type ] = (int) $row->total;
					}

					$response = new WP_REST_Response(
						array(
							'site'       => home_url(),
							'prefix'     => $request['prefix'],
							'options'    => (object) $options,
							'user_meta'  => $user_meta,
							'terms'      => (object) $terms,
							'post_types' => (object) $post_types,
							'omitted'    => $omitted,
						)
					);
					$response->header( 'Cache-Control', 'no-store' );
					return $response;
				},
			)
		);
	}
);
